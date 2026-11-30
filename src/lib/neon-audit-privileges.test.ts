import { describe, expect, it } from "vitest";

type AuditRoleSafety = {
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
  can_write_application_relations: boolean;
  can_write_application_sequences: boolean;
};

function unsafePrivilegeNames(role: AuditRoleSafety): string[] {
  return Object.entries(role)
    .filter(([, enabled]) => enabled)
    .map(([privilege]) => privilege);
}

const safeRole: AuditRoleSafety = {
  is_superuser: false,
  role_can_create_databases: false,
  can_create_database_objects: false,
  can_create_roles: false,
  has_role_memberships: false,
  can_replicate: false,
  can_bypass_rls: false,
  can_create_application_schema: false,
  owns_application_schema: false,
  can_read_application_data: false,
  can_write_application_relations: false,
  can_write_application_sequences: false,
};

describe("Neon read-only role safety", () => {
  it("accepts a role limited to metadata and migration history", () => {
    expect(unsafePrivilegeNames(safeRole)).toEqual([]);
  });

  it("rejects SELECT access to application data", () => {
    expect(
      unsafePrivilegeNames({ ...safeRole, can_read_application_data: true })
    ).toContain("can_read_application_data");
  });

  it("rejects inherited memberships", () => {
    expect(
      unsafePrivilegeNames({ ...safeRole, has_role_memberships: true })
    ).toContain("has_role_memberships");
  });

  it("rejects write and ownership privileges", () => {
    expect(
      unsafePrivilegeNames({
        ...safeRole,
        can_write_application_relations: true,
        can_write_application_sequences: true,
        owns_application_schema: true,
      })
    ).toEqual([
      "owns_application_schema",
      "can_write_application_relations",
      "can_write_application_sequences",
    ]);
  });
});
