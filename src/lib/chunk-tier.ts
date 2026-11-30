import type { Client } from "pg";
import type { Tier } from "./types";

/**
 * Sincroniza a classificação de visibilidade sem invalidar o embedding.
 * A condição no UPDATE torna a operação idempotente em cargas concorrentes.
 */
export async function updateChunkTierIfChanged(
  client: Pick<Client, "query">,
  chunkId: string,
  currentTier: string,
  targetTier: Tier
): Promise<boolean> {
  if (currentTier === targetTier) return false;

  const result = await client.query(
    `UPDATE trechos
     SET tier = $1::chunk_tier
     WHERE id = $2
       AND tier IS DISTINCT FROM $1::chunk_tier`,
    [targetTier, chunkId]
  );

  return (result.rowCount ?? 0) > 0;
}
