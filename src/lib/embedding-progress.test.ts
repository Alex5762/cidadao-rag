import { describe, expect, it } from "vitest";
import { assertEmbeddingsComplete } from "./embedding-progress";

describe("assertEmbeddingsComplete", () => {
  it("aceita quando todos os embeddings pendentes foram processados", () => {
    expect(() => assertEmbeddingsComplete(12, 12)).not.toThrow();
  });

  it("aceita uma carga sem embeddings pendentes", () => {
    expect(() => assertEmbeddingsComplete(0, 0)).not.toThrow();
  });

  it("falha quando o orçamento de tempo deixa embeddings pendentes", () => {
    expect(() => assertEmbeddingsComplete(12, 7, "budget")).toThrow(
      "5 de 12 embeddings continuam pendentes (orçamento de tempo esgotado)"
    );
  });

  it("falha quando o rate limit interrompe o processamento", () => {
    expect(() => assertEmbeddingsComplete(20, 0, "rate_limit")).toThrow(
      "20 de 20 embeddings continuam pendentes (rate limit ou tentativas temporárias esgotadas)"
    );
  });

  it("falha quando há pendências sem motivo específico de interrupção", () => {
    expect(() => assertEmbeddingsComplete(4, 3)).toThrow(
      "1 de 4 embeddings continuam pendentes (processamento interrompido)"
    );
  });

  it("rejeita contagens inválidas", () => {
    expect(() => assertEmbeddingsComplete(-1, 0)).toThrow(RangeError);
    expect(() => assertEmbeddingsComplete(1, -1)).toThrow(RangeError);
    expect(() => assertEmbeddingsComplete(1, 2)).toThrow(RangeError);
    expect(() => assertEmbeddingsComplete(1.5, 1)).toThrow(RangeError);
  });
});
