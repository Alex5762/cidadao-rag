import { describe, expect, it, vi } from "vitest";
import type { Client } from "pg";
import { deleteStaleDocumentSections } from "./stale-sections";

describe("deleteStaleDocumentSections", () => {
  it("remove somente ordinais excedentes do documento informado", async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 3 });
    const client = { query } as unknown as Pick<Client, "query">;

    const removed = await deleteStaleDocumentSections(client, "doc-123", 4);

    expect(removed).toBe(3);
    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("WHERE documento_id = $1"),
      ["doc-123", 4]
    );
    expect(query.mock.calls[0][0]).toContain("ordinal >= $2");
  });

  it("remove todas as seções quando o documento atual não possui seções", async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 2 });
    const client = { query } as unknown as Pick<Client, "query">;

    const removed = await deleteStaleDocumentSections(client, "doc-empty", 0);

    expect(removed).toBe(2);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["doc-empty", 0]);
  });

  it("não executa SQL para contagens inválidas", async () => {
    const query = vi.fn();
    const client = { query } as unknown as Pick<Client, "query">;

    await expect(
      deleteStaleDocumentSections(client, "doc-123", -1)
    ).rejects.toThrow(RangeError);
    await expect(
      deleteStaleDocumentSections(client, "doc-123", 1.5)
    ).rejects.toThrow(RangeError);

    expect(query).not.toHaveBeenCalled();
  });

  it("trata rowCount nulo como zero", async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: null });
    const client = { query } as unknown as Pick<Client, "query">;

    await expect(
      deleteStaleDocumentSections(client, "doc-123", 2)
    ).resolves.toBe(0);
  });
});
