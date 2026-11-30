const TIER_RANK: Record<string, number> = {
  visitante: 0,
  assinante: 1,
  admin: 2,
};

export function tierRank(tier: string): number {
  if (!Object.prototype.hasOwnProperty.call(TIER_RANK, tier)) {
    throw new Error(`tier desconhecido: ${tier}`);
  }
  return TIER_RANK[tier];
}

export function canView(role: string, chunkTier: string): boolean {
  return tierRank(role) >= tierRank(chunkTier);
}

export function filterVisible<T extends { tier: string }>(
  chunks: T[],
  role: string
): T[] {
  const rank = tierRank(role);
  return chunks.filter((c) => tierRank(c.tier) <= rank);
}

/**
 * Fragmento SQL de visibilidade aplicado na query de recuperação —
 * o filtro acontece ANTES do contexto chegar ao LLM.
 */
export function buildVisibilityClause(role: string): string {
  const rank = tierRank(role);
  if (rank === 2) return "1 = 1";
  const allowed = Object.entries(TIER_RANK)
    .filter(([, r]) => r <= rank)
    .map(([t]) => `'${t}'`)
    .join(", ");
  return `tier IN (${allowed})`;
}
