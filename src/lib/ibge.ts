import type { NormalizedDoc, DocSection } from "./normalize";
import type { Tier } from "./types";

/**
 * Converte agregados do IBGE (servicodados v3) em documentos citáveis.
 * Cada (variável × período) vira um doc com seções por categoria —
 * assim a citação aponta "IPCA15 — Alimentação e bebidas — jul/2026".
 */

export interface IbgeSerieRow {
  /** Nome da classificação/categoria (ex. "Alimentação e bebidas") */
  categoria: string;
  /** Nome do nível geográfico/localidade (ex. "Brasil", "Rio de Janeiro") */
  localidade: string;
  /** Nome da variável (ex. "IPCA15 - Variação mensal") */
  variavel: string;
  unidade: string;
  /** Período no formato "Mês 2026" etc., como devolvido pela API. */
  periodo: string;
  valor: string;
}

export interface IbgeAgregadoMeta {
  id: number;
  nome: string;
  pesquisa: string;
  assunto: string;
  url: string;
}

export function formatPeriodo(periodo: string): string {
  // "Ano 2026" -> "2026"; "Mês 202607" -> "jul/2026"
  const month = /^M[êe]s\s+(\d{4})(\d{2})$/u.exec(periodo.trim());
  if (month) {
    const names = [
      "jan", "fev", "mar", "abr", "mai", "jun",
      "jul", "ago", "set", "out", "nov", "dez",
    ];
    const idx = Number(month[2]) - 1;
    return `${names[idx] ?? month[2]}/${month[1]}`;
  }
  return periodo.replace(/^Ano\s+/u, "");
}

export function buildIbgeDocs(
  meta: IbgeAgregadoMeta,
  rows: IbgeSerieRow[],
  tier: Tier = "visitante"
): NormalizedDoc[] {
  const byGroup = new Map<string, IbgeSerieRow[]>();
  for (const row of rows) {
    const key = `${row.variavel}__${row.periodo}`;
    const list = byGroup.get(key) ?? [];
    list.push(row);
    byGroup.set(key, list);
  }

  const docs: NormalizedDoc[] = [];
  for (const [key, group] of [...byGroup.entries()].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const [variavel, periodo] = key.split("__");
    const periodoFmt = formatPeriodo(periodo);
    const secoes: DocSection[] = group
      .sort((a, b) => a.categoria.localeCompare(b.categoria))
      .map((r) => ({
        rotulo: `${meta.pesquisa} — ${r.localidade} — ${r.categoria}`,
        texto: `${r.variavel} em ${periodoFmt} (${r.localidade}, ${r.categoria}): ${r.valor} ${r.unidade}`.trim(),
      }));
    if (secoes.length === 0) continue;
    docs.push({
      fonte: "ibge_serie",
      uriOficial: `${meta.url}?periodicidade=${periodoFmt}`,
      titulo: `${meta.pesquisa} — ${variavel} — ${periodoFmt}`,
      tier,
      secoes,
    });
  }
  return docs;
}
