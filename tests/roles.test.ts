import { describe, expect, it } from "vitest";
import { userSchema } from "../src/services/admin";
import { ROLE_LABELS, can, isFieldOnly, withManagers } from "../src/lib/rbac";

describe("two roles: PM Team and Electrician", () => {
  it("only PM Team or Electrician can be given out", () => {
    const base = { name: "A", email: "a@b.ca", active: true };
    expect(userSchema.safeParse({ ...base, role: "ADMIN" }).success).toBe(true);
    expect(userSchema.safeParse({ ...base, role: "ELECTRICIAN" }).success).toBe(true);
    expect(userSchema.safeParse({ ...base, role: "ACCOUNTING" }).success).toBe(false);
  });
  it("PM Team has office and field access; Electrician only the field app", () => {
    expect(ROLE_LABELS.ADMIN).toBe("PM Team");
    expect(can("ADMIN", "billing.edit") && can("ADMIN", "field.use") && can("ADMIN", "admin.users")).toBe(true);
    expect(isFieldOnly("ELECTRICIAN") && can("ELECTRICIAN", "field.use") && !can("ELECTRICIAN", "jobs.view")).toBe(true);
  });
  it("office alerts reach the PM Team", () => {
    expect(withManagers(["ACCOUNTING"])).toEqual(["ACCOUNTING", "ADMIN"]);
    expect(withManagers(["ELECTRICIAN"])).toEqual(["ELECTRICIAN"]);
  });
});
