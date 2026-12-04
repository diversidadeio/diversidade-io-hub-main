import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { TITULO_VOTACAO_MM, estadosVotacao } from "@/lib/maioresMelhoresVotacao";
import { CATEGORIAS } from "@/lib/maioresMelhores";
import { RankingVotacao } from "./RankingVotacao";
import { INTERVALO_VOTACAO_MS, useVotacaoMm } from "./useVotacaoMm";
import { mm } from "./estilo";

const horaBrasilia = new Intl.DateTimeFormat("pt-BR", {
  timeStyle: "medium",
  timeZone: "America/Sao_Paulo",
});

export default function AcompanharVotacao({ evento }: { evento: string }) {
  const { dados, falhaLeitura, carregando, atualizadoEm, atualizar } = useVotacaoMm(evento, true);
  const [categoriaId, setCategoriaId] = useState("");
  const quantidade = categoriaId === "quantidade";
  const desempenho = categoriaId === "desempenho";
  const rankingNegocios = desempenho || quantidade;
  const categoria = dados?.categorias.find((item) => item.id === categoriaId) ?? dados?.categorias[0];
  const linhas = dados?.ranking.filter((linha) => linha.categoria_id === categoria?.id) ?? [];

  return (
    <section aria-labelledby="acompanhar-titulo" className={mm.painel + " grid gap-5"}>
      <div>
        <h2 id="acompanhar-titulo" className={mm.titulo + " mb-2"}>Acompanhar {TITULO_VOTACAO_MM}</h2>
        {dados && <p className={mm.dica}>
          {dados.aberta ? "Votação aberta · apuração parcial" :
            dados.estado === "ativa" && Date.now() >= Date.parse(dados.fim)
              ? "Votação encerrada" : estadosVotacao[dados.estado]}
        </p>}
      </div>
      {dados && categoria && <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
        <legend className="mb-2 text-sm font-semibold">Categoria</legend>
        <div className="grid gap-2 lg:grid-cols-5">
          {dados.categorias.map((item) => (
            <button key={item.id} type="button" aria-pressed={!rankingNegocios && item.id === categoria.id}
              className={!rankingNegocios && item.id === categoria.id ? mm.botao : mm.botaoSecundario}
              onClick={() => setCategoriaId(item.id)}>
              {item.nome}
            </button>
          ))}
          <button type="button" aria-pressed={desempenho} className={desempenho ? mm.botao : mm.botaoSecundario}
            onClick={() => setCategoriaId("desempenho")}>Votação por desempenho</button>
          <button type="button" aria-pressed={quantidade} className={quantidade ? mm.botao : mm.botaoSecundario}
            onClick={() => setCategoriaId("quantidade")}>Quantidade de negócios</button>
        </div>
      </fieldset>}
      <p className={mm.dica}>
        Atualização automática a cada {INTERVALO_VOTACAO_MS / 1000} segundos.
        {atualizadoEm && " Última atualização às " + horaBrasilia.format(atualizadoEm) + " (horário de Brasília)."}
      </p>
      {falhaLeitura && <p role="status" className={mm.falha}>
        Não foi possível atualizar os votos. A próxima tentativa é automática.
      </p>}
      {!rankingNegocios && categoria && <h3 className="font-bold">{dados?.estado === "publicada" ? "Classificação definitiva" : "Ranking por categoria"}</h3>}
      <div className="flex items-center justify-between gap-3">
        {rankingNegocios && <h3 className="font-bold">{quantidade ? "Quantidade de negócios" : "Ranking por desempenho"}</h3>}
        {!rankingNegocios && categoria && <p className={mm.dica}>{linhas.length} {linhas.length === 1 ? "empresa" : "empresas"}</p>}
        <button type="button" className={mm.botaoSecundario + " ml-auto shrink-0"} disabled={carregando} onClick={() => void atualizar()}>
          <RefreshCw aria-hidden="true" className={"size-4 " + (carregando ? "motion-safe:animate-spin" : "")} />
          {carregando ? "Atualizando…" : "Recarregar"}
        </button>
      </div>
      {rankingNegocios ? <>
        <p className={mm.dica}>{quantidade ? "Percentual das notas cadastradas em cada categoria." : "Percentual do valor dos negócios validados em cada categoria."}</p>
        {((quantidade ? dados?.quantidade : dados?.desempenho) ?? []).map((grupo) => (
          <section key={grupo.categoria} className="grid gap-3">
            <h4 className="font-bold">{CATEGORIAS[grupo.categoria]}</h4>
            {grupo.linhas.length ? <RankingVotacao linhas={grupo.linhas} legendaPercentual={quantidade ? "das notas cadastradas" : "do valor validado"} />
              : <p className={mm.dica}>{quantidade ? "Nenhuma nota cadastrada nesta categoria." : "Nenhum negócio validado nesta categoria."}</p>}
          </section>
        ))}
      </> : categoria ? <RankingVotacao linhas={linhas} /> : !falhaLeitura && <p role="status" className={mm.dica}>
        {dados === undefined ? "Carregando votação…" : "Nenhuma categoria disponível."}
      </p>}
    </section>
  );
}
