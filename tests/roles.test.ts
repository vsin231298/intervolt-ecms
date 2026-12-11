import { describe, expect, it } from "vitest";
import { userSchema } from "../src/services/admin";
import { ROLE_LABELS, can, isFieldOnly, withManagers } from "../src/lib/rbac";

describe("roles: Admin, PM Team and Electrician", () => {
  it("only Admin, PM Team or Electrician can be given out", () => {
    const base = { name: "A", email: "a@b.ca", active: true };
    expect(userSchema.safeParse({ ...base, role: "ADMIN" }).success).toBe(true);
    expect(userSchema.safeParse({ ...base, role: "PROJECT_MANAGER" }).success).toBe(true);
    expect(userSchema.safeParse({ ...base, role: "ELECTRICIAN" }).success).toBe(true);
    expect(userSchema.safeParse({ ...base, role: "ACCOUNTING" }).success).toBe(false);
  });
  it("PM Team has office and field access; Electrician only the field app", () => {
    expect([ROLE_LABELS.ADMIN, ROLE_LABELS.PROJECT_MANAGER]).toEqual(["Admin", "PM Team"]);
    expect(can("ADMIN", "admin.users") && can("ADMIN", "admin.settings")).toBe(true);
    expect(can("PROJECT_MANAGER", "billing.edit") && can("PROJECT_MANAGER", "field.use") && can("PROJECT_MANAGER", "supplierInvoice.edit")).toBe(true);
    expect(can("PROJECT_MANAGER", "admin.users") || can("PROJECT_MANAGER", "admin.settings") || can("PROJECT_MANAGER", "admin.audit")).toBe(false);
    expect(isFieldOnly("ELECTRICIAN") && can("ELECTRICIAN", "field.use") && !can("ELECTRICIAN", "jobs.view")).toBe(true);
  });
  it("office alerts reach the PM Team", () => {
    expect(withManagers(["ACCOUNTING"])).toEqual(["ACCOUNTING", "PROJECT_MANAGER", "ADMIN"]);
    expect(withManagers(["ELECTRICIAN"])).toEqual(["ELECTRICIAN"]);
  });
});
