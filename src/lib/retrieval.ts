import type { Tier } from "./types";

const TIER_RANK: Record<Tier, number> = {
  visitante: 0,
  assinante: 1,
  admin: 2,
};

export function tierRankOf(tier: string): number {
  const r = TIER_RANK[tier as Tier];
  if (r === undefined) throw new Error(`tier desconhecido: ${tier}`);
  return r;
}

/**
 * Converte pergunta de linguagem natural em expressão tsquery OR.
 * Stopwords pt-BR e tokens curtos caem; cada termo sobrevivente é citado.
 * (AND would-be kills recall em pergunta longa; OR + ts_rank ranqueia.)
 */
const STOPWORDS = new Set([
  "a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "na", "no",
  "nas", "nos", "em", "para", "por", "com", "sem", "que", "qual", "quais", "quando",
  "como", "quem", "é", "sao", "são", "seu", "sua", "meu", "minha", "ao", "aos",
  "á", "à", "às", "e", "ou", "ser", "esta", "este", "essa", "isso", "isto", "tem",
  "possui", "existe", "pode", "deve", "diz", "sobre", "quantos", "quantas", "quanto",
]);

export function buildTsQuery(question: string): string {
  const tokens = question
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
  if (tokens.length === 0) return "''";
  return [...new Set(tokens)].map((t) => `'${t}'`).join(" | ");
}

/** SQL lexical (BM25-ish com ts_rank); parâmetros: $1 tsquery, $2 tier IN já montado no app via allowlist. */
export function lexicalSearchSql(allowedTiers: string[]): string {
  for (const t of allowedTiers) tierRankOf(t); // valida antes de montar SQL
  return `
    SELECT t.id, d.uri_oficial, t.texto, t.tier,
           ts_rank(t.tsv, to_tsquery('portuguese', $1)) AS score
    FROM trechos t
    JOIN documentos d ON d.id = t.documento_id
    WHERE t.tsv @@ to_tsquery('portuguese', $1)
      AND t.tier::text IN (${allowedTiers.map((t) => `'${t}'`).join(", ")})
    ORDER BY score DESC
    LIMIT $2`;
}

/** Híbrido (Fase 3+): fusão por rank feita em app (RRF) de duas queries. */
export function vectorSearchSql(allowedTiers: string[]): string {
  for (const t of allowedTiers) tierRankOf(t);
  return `
    SELECT t.id, d.uri_oficial, t.texto, t.tier,
           1 - (t.embedding <=> $1::vector) AS score
    FROM trechos t
    JOIN documentos d ON d.id = t.documento_id
    WHERE t.embedding IS NOT NULL
      AND t.tier::text IN (${allowedTiers.map((t) => `'${t}'`).join(", ")})
    ORDER BY t.embedding <=> $1::vector
    LIMIT $2`;
}

export interface EvalCaseResult {
  pergunta: string;
  rank: number; // 1-based posição do primeiro hit; 0 = não achou no top-k
}

export function recallAtK(results: EvalCaseResult[]): number {
  if (results.length === 0) return 0;
  return results.filter((r) => r.rank > 0).length / results.length;
}

export function mrr(results: EvalCaseResult[]): number {
  if (results.length === 0) return 0;
  return (
    results.reduce((acc, r) => acc + (r.rank > 0 ? 1 / r.rank : 0), 0) /
    results.length
  );
}

export function tierLeaks(
  rows: { tier: string }[],
  role: string,
): number {
  const max = tierRankOf(role);
  return rows.filter((r) => tierRankOf(r.tier) > max).length;
}
