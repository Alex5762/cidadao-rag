/**
 * Valida o lote inteiro antes de permitir qualquer persistência no banco.
 * Recebe unknown porque a resposta HTTP é uma fronteira de confiança.
 */
export function validateEmbeddingBatch(
  value: unknown,
  expectedCount: number,
  expectedDimensions: number
): number[][] {
  if (!Number.isSafeInteger(expectedCount) || expectedCount < 0) {
    throw new Error("quantidade esperada de embeddings inválida");
  }
  if (!Number.isSafeInteger(expectedDimensions) || expectedDimensions <= 0) {
    throw new Error("dimensão esperada de embedding inválida");
  }
  if (!Array.isArray(value) || value.length !== expectedCount) {
    throw new Error(
      `Gemini devolveu contagem de embeddings inconsistente (esperado: ${expectedCount})`
    );
  }

  const validated: number[][] = [];
  for (let vectorIndex = 0; vectorIndex < expectedCount; vectorIndex++) {
    const candidate: unknown = value[vectorIndex];
    if (!Array.isArray(candidate) || candidate.length !== expectedDimensions) {
      throw new Error(
        `embedding ${vectorIndex} tem dimensão inválida (esperado: ${expectedDimensions})`
      );
    }

    const vector: number[] = [];
    for (let componentIndex = 0; componentIndex < expectedDimensions; componentIndex++) {
      const component: unknown = candidate[componentIndex];
      if (typeof component !== "number" || !Number.isFinite(component)) {
        throw new Error(
          `embedding ${vectorIndex} contém valor não numérico ou não finito na posição ${componentIndex}`
        );
      }
      vector.push(component);
    }
    validated.push(vector);
  }

  return validated;
}
