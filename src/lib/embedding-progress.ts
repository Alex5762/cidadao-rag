export type EmbeddingStopReason = "budget" | "rate_limit";

/**
 * Impede que uma carga seja considerada bem-sucedida enquanto houver
 * embeddings pendentes. O próximo run pode retomá-los pelo hash incremental.
 */
export function assertEmbeddingsComplete(
  totalPending: number,
  completed: number,
  stopReason?: EmbeddingStopReason
): void {
  if (
    !Number.isSafeInteger(totalPending) ||
    !Number.isSafeInteger(completed) ||
    totalPending < 0 ||
    completed < 0 ||
    completed > totalPending
  ) {
    throw new RangeError("contagem de embeddings inválida");
  }

  const remaining = totalPending - completed;
  if (remaining === 0) return;

  const reason =
    stopReason === "budget"
      ? "orçamento de tempo esgotado"
      : stopReason === "rate_limit"
        ? "rate limit ou tentativas temporárias esgotadas"
        : "processamento interrompido";

  throw new Error(
    `carga incompleta: ${remaining} de ${totalPending} embeddings continuam pendentes (${reason}); o próximo run poderá retomá-los`
  );
}
