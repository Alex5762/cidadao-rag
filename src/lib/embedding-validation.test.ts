import { describe, expect, it } from "vitest";
import {
  parseGeminiEmbeddingResponse,
  validateEmbeddingBatch,
} from "./embedding-validation";

describe("validateEmbeddingBatch", () => {
  it("accepts a complete batch with the expected dimensions", () => {
    const vectors = [[0.1, -0.2, 0.3], [0, 1, -1]];

    expect(validateEmbeddingBatch(vectors, 2, 3)).toEqual(vectors);
  });

  it("rejects a response that is not an array", () => {
    expect(() => validateEmbeddingBatch(null, 1, 3)).toThrow(/contagem/);
    expect(() => validateEmbeddingBatch({ embeddings: [] }, 0, 3)).toThrow(/contagem/);
  });

  it("rejects a batch with a different number of vectors", () => {
    expect(() => validateEmbeddingBatch([[0.1, 0.2]], 2, 2)).toThrow(/contagem/);
    expect(() => validateEmbeddingBatch([[0.1, 0.2], [0.3, 0.4]], 1, 2)).toThrow(/contagem/);
  });

  it("rejects missing or malformed vectors", () => {
    expect(() => validateEmbeddingBatch([null], 1, 2)).toThrow(/dimensão/);
    expect(() => validateEmbeddingBatch([undefined], 1, 2)).toThrow(/dimensão/);
  });

  it("rejects vectors with too few or too many dimensions", () => {
    expect(() => validateEmbeddingBatch([[0.1, 0.2]], 1, 3)).toThrow(/dimensão/);
    expect(() => validateEmbeddingBatch([[0.1, 0.2, 0.3, 0.4]], 1, 3)).toThrow(/dimensão/);
  });

  it("rejects NaN and positive or negative infinity", () => {
    expect(() => validateEmbeddingBatch([[0.1, Number.NaN]], 1, 2)).toThrow(/não finito/);
    expect(() => validateEmbeddingBatch([[0.1, Number.POSITIVE_INFINITY]], 1, 2)).toThrow(/não finito/);
    expect(() => validateEmbeddingBatch([[Number.NEGATIVE_INFINITY, 0.2]], 1, 2)).toThrow(/não finito/);
  });

  it("rejects strings, nulls and sparse vector components", () => {
    expect(() => validateEmbeddingBatch([[0.1, "0.2"]], 1, 2)).toThrow(/não numérico/);
    expect(() => validateEmbeddingBatch([[0.1, null]], 1, 2)).toThrow(/não numérico/);
    const sparse = new Array(2);
    sparse[0] = 0.1;
    expect(() => validateEmbeddingBatch([sparse], 1, 2)).toThrow(/não numérico/);
  });

  it("rejects invalid expected counts and dimensions", () => {
    expect(() => validateEmbeddingBatch([], -1, 3)).toThrow(/quantidade esperada/);
    expect(() => validateEmbeddingBatch([], 1.5, 3)).toThrow(/quantidade esperada/);
    expect(() => validateEmbeddingBatch([], 0, 0)).toThrow(/dimensão esperada/);
    expect(() => validateEmbeddingBatch([], 0, Number.NaN)).toThrow(/dimensão esperada/);
  });
});


describe("parseGeminiEmbeddingResponse", () => {
  it("parses the actual Gemini embeddings[].values response shape", () => {
    const response = {
      embeddings: [
        { values: [0.1, -0.2, 0.3] },
        { values: [0.4, 0.5, -0.6] },
      ],
    };

    expect(parseGeminiEmbeddingResponse(response, 2, 3)).toEqual([
      [0.1, -0.2, 0.3],
      [0.4, 0.5, -0.6],
    ]);
  });

  it("rejects a missing or malformed response envelope", () => {
    expect(() => parseGeminiEmbeddingResponse(null, 1, 3)).toThrow(/formato inválido/);
    expect(() => parseGeminiEmbeddingResponse({}, 1, 3)).toThrow(/formato inválido/);
    expect(() => parseGeminiEmbeddingResponse({ embeddings: {} }, 1, 3)).toThrow(/contagem/);
  });

  it("rejects missing values and malformed entries", () => {
    expect(() => parseGeminiEmbeddingResponse({ embeddings: [{}] }, 1, 3)).toThrow(/dimensão/);
    expect(() => parseGeminiEmbeddingResponse({ embeddings: [null] }, 1, 3)).toThrow(/dimensão/);
    expect(() => parseGeminiEmbeddingResponse({ embeddings: [{ values: [0.1, "0.2", 0.3] }] }, 1, 3)).toThrow(/não numérico/);
  });

  it("rejects a bad vector anywhere in the response before returning a batch", () => {
    const response = {
      embeddings: [
        { values: [0.1, 0.2, 0.3] },
        { values: [0.4, Number.NaN, 0.6] },
      ],
    };

    expect(() => parseGeminiEmbeddingResponse(response, 2, 3)).toThrow(/não finito/);
  });
});
