export interface NeonAuditConnectionIdentity {
  database_name: string;
  role_name: string;
}

export function assertNeonAuditConnectionIdentity(
  identity: NeonAuditConnectionIdentity
): void {
  if (identity.role_name !== "cidadao_rag_auditor") {
    throw new Error("A conexão da auditoria deve utilizar a role cidadao_rag_auditor.");
  }

  if (identity.database_name !== "neondb") {
    throw new Error("A auditoria deve conectar exclusivamente ao database neondb.");
  }
}
