import { describe, expect, it } from "vitest";
import { chunkByParagraphs } from "./chunking";

describe("chunkByParagraphs", () => {
  it("mantem paragrafos curtos juntos ate o limite", () => {
    const text = "Primeiro paragrafo.\n\nSegundo paragrafo.";
    const chunks = chunkByParagraphs(text, { maxChars: 900 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("Primeiro");
    expect(chunks[0]).toContain("Segundo");
  });

  it("nunca excede maxChars", () => {
    const text = Array.from(
      { length: 50 },
      (_, i) => `Paragrafo numero ${i} com algum texto de enchute.`
    ).join("\n\n");
    const chunks = chunkByParagraphs(text, { maxChars: 200 });
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(200);
    }
  });

  it("quebra paragrafo gigante por frases", () => {
    const giant = "Frase curta. ".repeat(80);
    const chunks = chunkByParagraphs(giant, { maxChars: 100 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(100);
    }
  });

  it("aplica overlap entre chunks", () => {
    const text = "AAA BBB CCC.\n\nDDD EEE FFF.";
    const chunks = chunkByParagraphs(text, {
      maxChars: 12,
      overlapChars: 8,
    });
    expect(chunks.length).toBe(2);
    expect(chunks[1].startsWith(chunks[0].slice(-8))).toBe(true);
  });

  it("ignora paragrafos vazios", () => {
    const chunks = chunkByParagraphs("um.\n\n   \n\ndois.");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toBe("um.\n\ndois.");
  });

  it("valida parametros", () => {
    expect(() => chunkByParagraphs("x", { maxChars: 0 })).toThrow();
    expect(() =>
      chunkByParagraphs("x", { maxChars: 10, overlapChars: 10 })
    ).toThrow();
  });
});
