import { describe, expect, it } from "vitest";
import {
  getUnsafeNeonAuditPrivileges,
  type NeonAuditRoleSafety,
} from "./neon-audit-privileges";

const safeRole: NeonAuditRoleSafety = {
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
  can_read_application_columns: false,
  can_write_application_relations: false,
  can_write_application_columns: false,
  can_read_application_sequences: false,
  can_write_application_sequences: false,
};

describe("Neon read-only role safety", () => {
  it("accepts a role limited to metadata and migration history", () => {
    expect(getUnsafeNeonAuditPrivileges(safeRole)).toEqual([]);
  });

  it("rejects SELECT access to application data", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
        ...safeRole,
        can_read_application_data: true,
      })
    ).toContain("can_read_application_data");
  });

  it("rejects column-level SELECT grants on application data", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
        ...safeRole,
        can_read_application_columns: true,
      })
    ).toContain("can_read_application_columns");
  });

  it("rejects column-level INSERT or UPDATE grants", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
        ...safeRole,
        can_write_application_columns: true,
      })
    ).toContain("can_write_application_columns");
  });

  it("rejects SELECT access to application sequences", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
        ...safeRole,
        can_read_application_sequences: true,
      })
    ).toContain("can_read_application_sequences");
  });

  it("rejects inherited memberships", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
        ...safeRole,
        has_role_memberships: true,
      })
    ).toContain("has_role_memberships");
  });

  it("rejects write and ownership privileges", () => {
    expect(
      getUnsafeNeonAuditPrivileges({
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
