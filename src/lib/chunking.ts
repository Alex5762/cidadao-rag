export interface ChunkingOptions {
  maxChars?: number;
  overlapChars?: number;
}

function splitSentences(paragraph: string, maxChars: number): string[] {
  const sentences = paragraph.match(/[^.!?…]+[.!?…]*\s*/g) ?? [paragraph];
  const parts: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length > maxChars && current !== "") {
      parts.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim() !== "") parts.push(current.trim());
  return parts.filter((p) => p.length > 0);
}

export function chunkByParagraphs(
  text: string,
  options: ChunkingOptions = {}
): string[] {
  const maxChars = options.maxChars ?? 900;
  const overlapChars = options.overlapChars ?? 0;
  if (maxChars <= 0) throw new Error("maxChars deve ser positivo");
  if (overlapChars >= maxChars)
    throw new Error("overlapChars deve ser menor que maxChars");

  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const atomic: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) atomic.push(paragraph);
    else atomic.push(...splitSentences(paragraph, maxChars));
  }

  const merged: string[] = [];
  let current = "";
  for (const piece of atomic) {
    const candidate = current === "" ? piece : `${current}\n\n${piece}`;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      merged.push(current);
      current = piece;
    }
  }
  if (current !== "") merged.push(current);

  if (overlapChars === 0) return merged;

  const withOverlap: string[] = [merged[0]];
  for (let i = 1; i < merged.length; i++) {
    const tail = merged[i - 1].slice(-overlapChars);
    withOverlap.push(`${tail}\n\n${merged[i]}`);
  }
  return withOverlap.map((c) => c.slice(0, maxChars));
}
