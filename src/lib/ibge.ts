import type { NormalizedDoc, DocSection } from "./normalize";
import type { Tier } from "./types";

/**
 * Converte agregados do IBGE (servicodados v3) em documentos citáveis.
 * Cada (variável × período) vira um doc com seções por categoria —
 * assim a citação aponta "IPCA15 — Alimentação e bebidas — jul/2026".
 */

export interface IbgeSerieRow {
  /** Identificador numérico da variável na API do IBGE. */
  variavelId: number;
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
  /** Base oficial da API de Agregados v3, sem barra final. */
  apiUrl: string;
}

/** Converte o rótulo de período em código aceito pelo caminho da API. */
function periodoApiId(periodo: string): string {
  const normalized = periodo.trim();
  const month = /^M[êe]s\s+(\d{6})$/u.exec(normalized);
  if (month) return month[1];
  const year = /^Ano\s+(\d{4})$/u.exec(normalized);
  if (year) return year[1];
  return normalized;
}

/**
 * URI exata da consulta oficial: agregado + período + variável + filtros.
 * Isso também torna a identidade persistida de cada série inequívoca.
 */
function buildIbgeSourceUri(
  meta: IbgeAgregadoMeta,
  variavelId: number,
  periodo: string
): string {
  const baseUrl = meta.apiUrl.replace(/\/+$/u, "");
  const url = new URL(
    `${baseUrl}/${meta.id}/periodos/${encodeURIComponent(periodoApiId(periodo))}/variaveis/${variavelId}`
  );
  url.searchParams.set("regiao", "N1@1");
  url.searchParams.set("classificacao_n10[0]", "1");
  return url.toString();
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
  const byGroup = new Map<
    string,
    { variavelId: number; variavel: string; periodo: string; rows: IbgeSerieRow[] }
  >();

  for (const row of rows) {
    // O ID é a identidade da variável; o nome é apenas um rótulo exibido.
    const key = JSON.stringify([row.variavelId, row.periodo]);
    const group = byGroup.get(key);
    if (group) {
      group.rows.push(row);
    } else {
      byGroup.set(key, {
        variavelId: row.variavelId,
        variavel: row.variavel,
        periodo: row.periodo,
        rows: [row],
      });
    }
  }

  const docs: NormalizedDoc[] = [];
  const groups = [...byGroup.values()].sort((a, b) =>
    a.variavelId - b.variavelId || a.periodo.localeCompare(b.periodo)
  );

  for (const { variavelId, variavel, periodo, rows: group } of groups) {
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
      uriOficial: buildIbgeSourceUri(meta, variavelId, periodo),
      titulo: `${meta.pesquisa} — ${variavel} — ${periodoFmt}`,
      tier,
      secoes,
    });
  }
  return docs;
}
