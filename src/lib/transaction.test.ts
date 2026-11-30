import { describe, expect, it, vi } from "vitest";
import type { Client } from "pg";
import { withTransaction } from "./transaction";

function fakeClient() {
  const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
  return {
    query,
    client: { query } as unknown as Pick<Client, "query">,
  };
}

describe("withTransaction", () => {
  it("confirma a transação e retorna o resultado da operação", async () => {
    const { query, client } = fakeClient();
    const operation = vi.fn().mockResolvedValue({ documentId: "doc-1" });

    const result = await withTransaction(client, operation);

    expect(result).toEqual({ documentId: "doc-1" });
    expect(query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "COMMIT"]);
    expect(operation).toHaveBeenCalledOnce();
  });

  it("reverte a transação quando a operação falha", async () => {
    const { query, client } = fakeClient();
    const failure = new Error("falha ao gravar seção");
    const operation = vi.fn().mockRejectedValue(failure);

    await expect(withTransaction(client, operation)).rejects.toBe(failure);

    expect(query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("tenta reverter se o COMMIT falhar e preserva o erro do commit", async () => {
    const { query, client } = fakeClient();
    const failure = new Error("falha no commit");
    query.mockImplementation(async (sql: string) => {
      if (sql === "COMMIT") throw failure;
      return { rows: [], rowCount: 0 };
    });

    await expect(withTransaction(client, async () => "ok")).rejects.toBe(failure);

    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      "BEGIN",
      "COMMIT",
      "ROLLBACK",
    ]);
  });

  it("não executa a operação nem tenta rollback quando BEGIN falha", async () => {
    const { query, client } = fakeClient();
    const failure = new Error("falha ao iniciar transação");
    query.mockRejectedValueOnce(failure);
    const operation = vi.fn();

    await expect(withTransaction(client, operation)).rejects.toBe(failure);

    expect(operation).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith("BEGIN");
  });

  it("preserva a falha original se o rollback também falhar", async () => {
    const { query, client } = fakeClient();
    const operationFailure = new Error("falha na operação");
    query.mockImplementation(async (sql: string) => {
      if (sql === "ROLLBACK") throw new Error("falha no rollback");
      return { rows: [], rowCount: 0 };
    });

    await expect(
      withTransaction(client, async () => { throw operationFailure; })
    ).rejects.toBe(operationFailure);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "ROLLBACK"]);
  });
});
