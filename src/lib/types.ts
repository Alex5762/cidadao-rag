export type Tier = "visitante" | "assinante" | "admin";

export interface Chunk {
  id: string;
  documentId: string;
  text: string;
  /** Tier mínima exigida para enxergar este chunk na recuperação. */
  tier: Tier;
  sourceUrl: string;
}

export interface Scored {
  chunkId: string;
  score: number;
}

export type Ranked = string[];
