import type { Ranked, Scored } from "./types";

/**
 * Reciprocal Rank Fusion — combina ranqueamentos de Busca Denso + BM25 (Fase 3).
 * score(d) = Σ listas 1/(k + rank). Determinístico: empate resolvido por id.
 */
export function reciprocalRankFusion(
  lists: Ranked[],
  k = 60
): Scored[] {
  if (k <= 0) throw new Error("k deve ser positivo");
  const totals = new Map<string, number>();
  for (const list of lists) {
    list.forEach((chunkId, index) => {
      const previous = totals.get(chunkId) ?? 0;
      totals.set(chunkId, previous + 1 / (k + index + 1));
    });
  }
  return Array.from(totals.entries())
    .map(([chunkId, score]) => ({ chunkId, score }))
    .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId));
}
