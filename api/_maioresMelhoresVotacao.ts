import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { calcularRankingDesempenho, type MmEmpresa, type MmNegocio } from "../client/src/lib/maioresMelhores.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Requisicao {
  method?: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

interface Resposta {
  setHeader(nome: string, valor: string): unknown;
  status(codigo: number): Resposta;
  json(dados: unknown): unknown;
}

async function carregarDesempenho(banco: SupabaseClient, evento: string) {
  const empresas: Pick<MmEmpresa, "id" | "categoria" | "razao_social">[] = [];
  const negocios: Pick<MmNegocio, "empresa_id" | "status" | "cnpj_parceiro" | "valor_centavos">[] = [];
  let maisEmpresas: boolean = true;
  let maisNegocios: boolean = true;
  for (let offset = 0; maisEmpresas || maisNegocios; offset += 500) {
    const [cadastros, validados]: [
      { data: typeof empresas | null; error: unknown } | null,
      { data: typeof negocios | null; error: unknown } | null,
    ] = await Promise.all([
      maisEmpresas ? banco.from("mm_empresas").select("id,categoria,razao_social").eq("evento_id", evento)
        .order("id").range(offset, offset + 499) : null,
      maisNegocios ? banco.from("mm_negocios").select("empresa_id,status,cnpj_parceiro,valor_centavos")
        .eq("evento_id", evento).eq("status", "validado").order("id").range(offset, offset + 499) : null,
    ]);
    if (cadastros?.error) throw cadastros.error;
    if (validados?.error) throw validados.error;
    empresas.push(...(cadastros?.data ?? []));
    negocios.push(...(validados?.data ?? []));
    maisEmpresas = cadastros?.data?.length === 500;
    maisNegocios = validados?.data?.length === 500;
  }
  return calcularRankingDesempenho(empresas, negocios);
}

export async function tratarVotacaoMm(req: Requisicao, res: Resposta) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ erro: "Método não permitido." });
  }

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) return res.status(503).json({ erro: "Votação indisponível." });
  const banco = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    if (req.method === "GET") {
      const evento = req.query?.evento;
      if (typeof evento !== "string" || !UUID.test(evento)) {
        return res.status(400).json({ erro: "Edição inválida." });
      }
      const { socio, categoria } = req.query ?? {};
      if (socio !== undefined) {
        if (typeof socio !== "string" || socio.trim().length < 3 || socio.length > 150
          || typeof categoria !== "string" || !UUID.test(categoria)) {
          return res.status(400).json({ erro: "Pesquisa inválida." });
        }
        const resultado = await banco.rpc("mm_buscar_concorrentes_por_socio", {
          p_evento: evento, p_categoria: categoria, p_nome: socio.trim(),
        });
        if (resultado.error) throw resultado.error;
        return res.json({ concorrentes: resultado.data });
      }
      const configuracao = await banco.from("mm_votacoes").select("estado,inicio,fim,mm_eventos!inner(ativo)")
        .eq("evento_id", evento).eq("mm_eventos.ativo", true).maybeSingle();
      if (configuracao.error) throw configuracao.error;
      const votacao = configuracao.data;
      if (!votacao || votacao.estado === "rascunho") return res.json(null);

      const categorias = await banco.from("mm_voto_categorias").select("id,nome,catalogo,ativa")
        .eq("evento_id", evento).order("nome", { ascending: false });
      if (categorias.error) throw categorias.error;
      const catalogo = categorias.data.filter((categoria) => categoria.catalogo);
      const publicas = (catalogo.length ? catalogo : categorias.data).filter((categoria) => categoria.ativa);
      const ranking = [];
      for (let offset = 0; publicas.length; offset += 500) {
        const pagina = await banco.from("mm_voto_ranking").select("*").eq("evento_id", evento)
          .in("categoria_id", publicas.map((categoria) => categoria.id))
          .order("id").range(offset, offset + 499);
        if (pagina.error) throw pagina.error;
        ranking.push(...pagina.data.map(({ votos, ...linha }) => ({ ...linha, posicao: votos > 0 ? linha.posicao : 0 })));
        if (pagina.data.length < 500) break;
      }
      const agora = Date.now();
      return res.json({
        inicio: votacao.inicio,
        fim: votacao.fim,
        estado: votacao.estado,
        aberta: votacao.estado === "ativa" && agora >= Date.parse(votacao.inicio) && agora < Date.parse(votacao.fim),
        categorias: publicas.map(({ id, nome }) => ({ id, nome })),
        ranking,
        ...(req.query?.desempenho === "1" && { desempenho: await carregarDesempenho(banco, evento) }),
      });
    }

    const { evento, concorrentes, indicacoes = [], email } = (req.body ?? {}) as Record<string, unknown>;
    if (typeof evento !== "string" || !UUID.test(evento)
      || !Array.isArray(concorrentes) || !Array.isArray(indicacoes)
      || concorrentes.length + indicacoes.length < 1 || concorrentes.length + indicacoes.length > 9
      || !concorrentes.every((id: unknown) => typeof id === "string" && UUID.test(id))
      || new Set(concorrentes.map((id: string) => id.toLowerCase())).size !== concorrentes.length
      || !indicacoes.every((item) => item && typeof item.categoria_id === "string" && UUID.test(item.categoria_id)
        && typeof item.nome === "string" && item.nome.trim().length >= 2 && item.nome.length <= 150)
      || typeof email !== "string" || email.length > 254 || !EMAIL.test(email.trim())) {
      return res.status(400).json({ erro: "Selecione até 3 empresas por categoria e confira o e-mail." });
    }

    const resultado = await banco.rpc("mm_registrar_votos_com_indicacoes", {
      p_evento: evento,
      p_concorrentes: concorrentes,
      p_indicacoes: indicacoes.map(({ categoria_id, nome }) => ({ categoria_id, nome })),
      p_email: email.trim().toLowerCase(),
      p_comprovante: randomBytes(32).toString("hex"),
    });
    if (resultado.error?.code === "MM010") {
      return res.status(409).json({ erro: "Este e-mail já atingiu 10 votos para pelo menos uma das empresas selecionadas. Remova essa empresa da seleção e tente novamente." });
    }
    if (resultado.error) throw resultado.error;
    if (!resultado.data) return res.status(409).json({ erro: "Confira as empresas selecionadas e se a votação continua aberta." });
    return res.status(201).json({ sucesso: true, concorrentes: resultado.data });
  } catch (erro) {
    const codigo = (erro as { code?: string })?.code;
    console.error("Falha na votação Maiores & Melhores", codigo ?? "serviço indisponível");
    return res.status(503).json({ erro: "Não foi possível concluir a operação. Tente novamente." });
  }
}
