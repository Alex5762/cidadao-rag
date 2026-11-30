import type { Client } from "pg";

/**
 * Remove trechos que pertencem a ordinais além do fim da versão recebida.
 * Deve ser chamada somente depois que todas as seções atuais do documento
 * foram gravadas com sucesso.
 */
export async function deleteStaleDocumentSections(
  client: Pick<Client, "query">,
  documentId: string,
  expectedSectionCount: number
): Promise<number> {
  if (!Number.isInteger(expectedSectionCount) || expectedSectionCount < 0) {
    throw new RangeError("expectedSectionCount deve ser um inteiro não negativo");
  }

  const result = await client.query(
    `DELETE FROM trechos
     WHERE documento_id = $1
       AND ordinal >= $2`,
    [documentId, expectedSectionCount]
  );

  return result.rowCount ?? 0;
}
