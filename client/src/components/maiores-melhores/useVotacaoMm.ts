import { useCallback, useEffect, useRef, useState } from "react";
import type { CategoriaVoto, ConfiguracaoVoto, RankingVotoPublico } from "@/lib/maioresMelhoresVotacao";

import type { Categoria } from "@/lib/maioresMelhores";

export const API_VOTACAO_MM = "/api/maiores-melhores-votacao";
export const INTERVALO_VOTACAO_MS = 20000;

export interface Votacao extends ConfiguracaoVoto {
  aberta: boolean;
  categorias: Pick<CategoriaVoto, "id" | "nome">[];
  ranking: RankingVotoPublico[];
  desempenho?: { categoria: Categoria; linhas: RankingVotoPublico[] }[];
  quantidade?: Votacao["desempenho"];
}

export function useVotacaoMm(evento: string, incluirDesempenho = false) {
  const [dados, setDados] = useState<Votacao | null>();
  const [falhaLeitura, setFalhaLeitura] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<Date>();
  const requisicao = useRef<AbortController | undefined>(undefined);

  const atualizar = useCallback(async () => {
    if (!evento) return;
    requisicao.current?.abort();
    const controller = new AbortController();
    requisicao.current = controller;
    setCarregando(true);
    try {
      const resposta = await fetch(API_VOTACAO_MM + "?evento=" + encodeURIComponent(evento) + (incluirDesempenho ? "&desempenho=1" : ""), { signal: controller.signal });
      if (!resposta.ok) throw new Error("Falha ao carregar a votação.");
      const atual = await resposta.json() as Votacao | null;
      if (!controller.signal.aborted) {
        setDados(atual);
        setFalhaLeitura(false);
        setAtualizadoEm(new Date());
      }
    } catch {
      if (!controller.signal.aborted) setFalhaLeitura(true);
    } finally {
      if (!controller.signal.aborted) setCarregando(false);
    }
  }, [evento, incluirDesempenho]);

  useEffect(() => {
    if (!evento) return;
    void atualizar();
    const timer = window.setInterval(atualizar, INTERVALO_VOTACAO_MS);
    return () => { window.clearInterval(timer); requisicao.current?.abort(); };
  }, [atualizar]);

  return { dados, falhaLeitura, carregando, atualizadoEm, atualizar };
}
