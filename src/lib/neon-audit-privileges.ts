export interface NeonAuditRoleSafety {
  is_superuser: boolean;
  role_can_create_databases: boolean;
  can_create_database_objects: boolean;
  can_create_roles: boolean;
  has_role_memberships: boolean;
  can_replicate: boolean;
  can_bypass_rls: boolean;
  can_create_application_schema: boolean;
  owns_application_schema: boolean;
  can_read_application_data: boolean;
  can_read_application_columns: boolean;
  can_write_application_relations: boolean;
  can_write_application_columns: boolean;
  can_read_application_sequences: boolean;
  can_write_application_sequences: boolean;
}

export function getUnsafeNeonAuditPrivileges(role: NeonAuditRoleSafety): string[] {
  return Object.entries(role)
    .filter(([, enabled]) => enabled)
    .map(([privilege]) => privilege);
}
