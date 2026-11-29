import type { Tier } from "./types";

/**
 * Documento normalizado no formato canônico do pipeline.
 * Toda fonte (Planalto, Câmara, IBGE) é convertida para cá antes de virar chunk.
 */
export interface NormalizedDoc {
  fonte: "planalto_lei" | "camara_proposicao" | "ibge_serie";
  uriOficial: string;
  titulo: string;
  publicadoEm?: string; // ISO date quando a fonte informa
  tier: Tier;
  /** Menores unidades citáveis (um artigo de lei; uma linha de contexto do IBGE). */
  secoes: DocSection[];
}

export interface DocSection {
  /** Rótulo citável: "Art. 39", "Título II — Capítulo V", "IPCA15 — Alimentação e bebidas" */
  rotulo: string;
  texto: string;
}
