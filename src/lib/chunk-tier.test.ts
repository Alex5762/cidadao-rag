import { describe, expect, it, vi } from "vitest";
import type { Client } from "pg";
import { updateChunkTierIfChanged } from "./chunk-tier";

function fakeClient(rowCount: number | null = 1) {
  const query = vi.fn().mockResolvedValue({ rows: [], rowCount });
  return {
    query,
    client: { query } as unknown as Pick<Client, "query">,
  };
}

describe("updateChunkTierIfChanged", () => {
  it("não executa UPDATE quando o tier já está sincronizado", async () => {
    const { query, client } = fakeClient();

    await expect(
      updateChunkTierIfChanged(client, "chunk-1", "visitante", "visitante")
    ).resolves.toBe(false);

    expect(query).not.toHaveBeenCalled();
  });

  it("atualiza somente o tier quando a classificação mudou", async () => {
    const { query, client } = fakeClient();

    await expect(
      updateChunkTierIfChanged(client, "chunk-1", "visitante", "assinante")
    ).resolves.toBe(true);

    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("SET tier = $1::chunk_tier"),
      ["assinante", "chunk-1"]
    );
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("tier IS DISTINCT FROM $1::chunk_tier");
    expect(sql).not.toMatch(/embedding\s*=/i);
  });

  it("não relata alteração quando outra carga já sincronizou o tier", async () => {
    const { query, client } = fakeClient(0);

    await expect(
      updateChunkTierIfChanged(client, "chunk-1", "visitante", "assinante")
    ).resolves.toBe(false);

    expect(query).toHaveBeenCalledOnce();
  });

  it("trata rowCount nulo como nenhuma linha atualizada", async () => {
    const { client } = fakeClient(null);

    await expect(
      updateChunkTierIfChanged(client, "chunk-1", "admin", "assinante")
    ).resolves.toBe(false);
  });
});
