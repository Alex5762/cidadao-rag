import type { Tier } from "./types";

const TIERS: readonly Tier[] = ["visitante", "assinante", "admin"];

const TIER_RANK: Record<Tier, number> = {
  visitante: 0,
  assinante: 1,
  admin: 2,
};

/**
 * Valida a classificação de um papel; não autentica a identidade.
 * Em handlers, o papel deve vir de uma sessão verificada no servidor,
 * nunca diretamente de body, query string ou header controlado pelo cliente.
 */
export function tierRank(tier: string): number {
  if (!Object.prototype.hasOwnProperty.call(TIER_RANK, tier)) {
    throw new Error(`tier desconhecido: ${tier}`);
  }
  return TIER_RANK[tier as Tier];
}

/** Lista os tiers que o papel pode recuperar, em ordem de privilégio crescente. */
export function visibleTiersForRole(role: string): Tier[] {
  const maxRank = tierRank(role);
  return TIERS.filter((tier) => TIER_RANK[tier] <= maxRank);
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
  const allowed = visibleTiersForRole(role);
  if (allowed.length === TIERS.length) return "1 = 1";
  return `tier IN (${allowed.map((tier) => `'${tier}'`).join(", ")})`;
}
