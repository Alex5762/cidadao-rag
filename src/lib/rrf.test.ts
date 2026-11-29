import { describe, expect, it } from "vitest";
import { reciprocalRankFusion } from "./rrf";

describe("reciprocalRankFusion", () => {
  it("pune documentos que aparecem nas duas listas no topo", () => {
    const fused = reciprocalRankFusion([
      ["a", "b", "c"],
      ["c", "a", "d"],
    ]);
    expect(fused[0].chunkId).toBe("a");
  });

  it("deterministico em empates (mesmo score ordena por id)", () => {
    // a e b cada um em uma lista, mesma posicao -> mesmo score -> desempate por id
    const one = reciprocalRankFusion([["a"], ["b"]]);
    const two = reciprocalRankFusion([["b"], ["a"]]);
    expect(one.map((r) => r.chunkId)).toEqual(["a", "b"]);
    expect(two.map((r) => r.chunkId)).toEqual(["a", "b"]);
  });

  it("lida com listas vazias", () => {
    expect(reciprocalRankFusion([[], []])).toEqual([]);
  });

  it("aceita mais de duas listas", () => {
    const fused = reciprocalRankFusion([
      ["a"],
      ["b"],
      ["a", "b"],
    ]);
    expect(fused[0].chunkId).toBe("a");
    expect(fused[1].chunkId).toBe("b");
  });

  it("valida k", () => {
    expect(() => reciprocalRankFusion([["a"]], 0)).toThrow();
  });
});
