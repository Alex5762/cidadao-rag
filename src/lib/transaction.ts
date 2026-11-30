import type { Client } from "pg";

/**
 * Executa uma operação em transação explícita.
 * Se a operação ou o COMMIT falhar, tenta reverter e preserva o erro original.
 */
export async function withTransaction<T>(
  client: Pick<Client, "query">,
  operation: () => Promise<T>
): Promise<T> {
  await client.query("BEGIN");
  try {
    const result = await operation();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Não mascara o erro que provocou a tentativa de rollback.
    }
    throw error;
  }
}
