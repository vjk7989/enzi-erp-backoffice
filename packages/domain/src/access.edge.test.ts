// S1.20.1 edges: the access model (ADR-030 and its addendum).
import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, AccountSchema, ROLES, can, canSee, deactivateProblem, emailTaken, roleChangeProblem } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const who = (action: string) => USER_ROLES.filter((r) => can(as(r), action)).sort();
const sees = (area: string) => USER_ROLES.filter((r) => canSee(as(r), area)).sort();
// Read-only view rights: holding them changes no data.
const READ_ONLY: string[] = ["attention.seeAll", "audit.view"];

describe("can(): guards", () => {
  it("an unknown action is refused for every role", () => {
    for (const r of USER_ROLES) {
      expect(can(as(r), "po.delete")).toBe(false);
      expect(can(as(r), "")).toBe(false);
      expect(can(as(r), "PO.RAISE")).toBe(false);
      expect(can(as(r), " po.raise")).toBe(false);
    }
  });

  it("an unknown role is refused, including a differently-cased real role", () => {
    expect(can({ role: "admin" as UserRole, status: "active" }, "po.raise")).toBe(false);
    expect(can({ role: "Founder" as UserRole, status: "active" }, "po.changePrice")).toBe(false);
    expect(can({ role: "" as UserRole, status: "active" }, "po.raise")).toBe(false);
  });

  it("an inactive user is refused every action, even the founder", () => {
    for (const a of ACTIONS) expect(can(as("founder", "inactive"), a.key)).toBe(false);
  });

  it("undefined and null users are refused", () => {
    expect(can(undefined, "po.raise")).toBe(false);
    expect(can(null, "po.raise")).toBe(false);
  });

  it("prototype keys never grant, as action or as role", () => {
    for (const key of ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"]) {
      for (const r of USER_ROLES) expect(can(as(r), key)).toBe(false);
      expect(can({ role: key as UserRole, status: "active" }, "po.raise")).toBe(false);
    }
  });
});

describe("canSee(): guards", () => {
  it("an unknown area is hidden for every role", () => {
    for (const r of USER_ROLES) {
      expect(canSee(as(r), "admin")).toBe(false);
      expect(canSee(as(r), "")).toBe(false);
      expect(canSee(as(r), "Buying")).toBe(false);
    }
  });

  it("an unknown role sees nothing", () => {
    for (const a of AREAS) expect(canSee({ role: "admin" as UserRole, status: "active" }, a.id)).toBe(false);
  });

  it("an inactive user sees nothing, even the founder", () => {
    for (const a of AREAS) expect(canSee(as("founder", "inactive"), a.id)).toBe(false);
  });

  it("undefined and null users see nothing", () => {
    expect(canSee(undefined, "today")).toBe(false);
    expect(canSee(null, "today")).toBe(false);
  });

  it("prototype keys never show an area", () => {
    for (const key of ["toString", "__proto__", "constructor", "hasOwnProperty"]) {
      for (const r of USER_ROLES) expect(canSee(as(r), key)).toBe(false);
      expect(canSee({ role: key as UserRole, status: "active" }, "today")).toBe(false);
    }
  });
});

describe("matrix highlights", () => {
  it("po.changePrice is founder only", () => expect(who("po.changePrice")).toEqual(["founder"]));
  it("invoice.decide is founder + finance", () => expect(who("invoice.decide")).toEqual(["finance", "founder"]));
  it("return.raise adds warehouse to the invoice people", () => {
    expect(who("return.raise")).toContain("warehouse");
    expect(who("return.raise")).toEqual(["finance", "founder", "sourcing", "warehouse"]);
  });
  it("sample.approveDesigner is designer only", () => expect(who("sample.approveDesigner")).toEqual(["designer"]));
  it("sample.approveFounder is founder only", () => expect(who("sample.approveFounder")).toEqual(["founder"]));
  it.each(["supplier.manage", "material.manage", "contract.manage"])("%s is founder + sourcing only", (key) => {
    expect(who(key)).toEqual(["founder", "sourcing"]);
  });
  it("users.manage is founder only", () => expect(who("users.manage")).toEqual(["founder"]));

  it("the auditor holds only the read-only attention.seeAll and audit.view, and no action that changes data", () => {
    expect(who("attention.seeAll")).toContain("auditor");
    expect(who("audit.view")).toContain("auditor");
    expect(ACTIONS.filter((a) => can(as("auditor"), a.key)).map((a) => a.key).sort()).toEqual(["attention.seeAll", "audit.view"]);
    for (const a of ACTIONS) if (!READ_ONLY.includes(a.key)) expect(can(as("auditor"), a.key), a.key).toBe(false);
  });

  it("the auditor sees buying, reports, money and stock", () => {
    for (const area of ["buying", "reports", "money", "stock"]) expect(canSee(as("auditor"), area)).toBe(true);
  });

  it("every role (active) has at least one area, and every role but the auditor has at least one action that changes data", () => {
    const changing = ACTIONS.filter((a) => !READ_ONLY.includes(a.key));
    for (const r of USER_ROLES) {
      expect(AREAS.some((a) => canSee(as(r), a.id))).toBe(true);
      expect(ACTIONS.some((a) => can(as(r), a.key))).toBe(true);
      expect(changing.some((a) => can(as(r), a.key)), r).toBe(r !== "auditor");
    }
  });

  it("every area named by an action exists, and every role in the matrix is a real role", () => {
    const areaIds = AREAS.map((a) => a.id as string);
    for (const a of ACTIONS) {
      expect(areaIds).toContain(a.area);
      for (const r of a.roles) expect(USER_ROLES).toContain(r);
    }
    for (const a of AREAS) for (const r of a.roles) expect(USER_ROLES).toContain(r);
  });

  it("a user with no status counts as active (seed rows without the field are not locked out)", () => {
    expect(can({ role: "founder" }, "po.changePrice")).toBe(true);
    expect(sees("today")).toEqual([...USER_ROLES].sort());
  });
});

describe("catalogues", () => {
  const unique = (xs: readonly string[]) => expect(new Set(xs).size).toBe(xs.length);

  it("ACTIONS has unique keys, labels and descriptions, none blank", () => {
    unique(ACTIONS.map((a) => a.key));
    unique(ACTIONS.map((a) => a.label));
    unique(ACTIONS.map((a) => a.description));
    for (const a of ACTIONS) {
      expect(a.label.trim()).not.toBe("");
      expect(a.description.trim()).not.toBe("");
      expect(a.key).toMatch(/^[a-z][a-zA-Z]*\.[a-zA-Z]+$/);
    }
  });

  it("ROLES has unique ids, labels and descriptions and covers exactly USER_ROLES", () => {
    unique(ROLES.map((r) => r.id));
    unique(ROLES.map((r) => r.label));
    unique(ROLES.map((r) => r.description));
    expect(ROLES.map((r) => r.id).sort()).toEqual([...USER_ROLES].sort());
    expect(ROLES).toHaveLength(10);
  });

  it("AREAS has unique ids", () => unique(AREAS.map((a) => a.id)));
});

describe("account rules", () => {
  type Row = { id: string; role: UserRole; status: "active" | "inactive"; email: string };
  const row = (id: string, role: UserRole, status: "active" | "inactive" = "active"): Row => ({ id, role, status, email: `${id}@enzi.example` });
  const one = [row("f1", "founder"), row("s1", "sourcing"), row("a1", "auditor")];
  const two = [...one, row("f2", "founder")];

  it("deactivate: yourself is refused, whatever your role", () => {
    expect(deactivateProblem(two, "f1", "f1")).toMatch(/own account/);
    expect(deactivateProblem(one, "s1", "s1")).toMatch(/own account/);
  });

  it("deactivate: the last active founder is refused, even by someone else", () => {
    expect(deactivateProblem(one, "f1", "s1")).toMatch(/founder/);
  });

  it("deactivate: with two active founders one may go", () => {
    expect(deactivateProblem(two, "f2", "f1")).toBeUndefined();
  });

  it("deactivate: a second founder who is already inactive does not count", () => {
    const rows = [...one, row("f2", "founder", "inactive")];
    expect(deactivateProblem(rows, "f1", "s1")).toMatch(/founder/);
  });

  it("deactivate: anyone else is fine; an unknown id is refused", () => {
    expect(deactivateProblem(one, "a1", "f1")).toBeUndefined();
    expect(deactivateProblem(one, "ghost", "f1")).toBeDefined();
  });

  it("role change: the last active founder cannot be demoted to any other role", () => {
    for (const r of USER_ROLES.filter((x) => x !== "founder")) expect(roleChangeProblem(one, "f1", r)).toMatch(/founder/);
    expect(roleChangeProblem(one, "f1", "founder")).toBeUndefined();
  });

  it("role change: with two active founders one may be demoted", () => {
    expect(roleChangeProblem(two, "f2", "auditor")).toBeUndefined();
  });

  it("role change: an unknown role or prototype key is refused", () => {
    expect(roleChangeProblem(one, "s1", "admin" as UserRole)).toBeDefined();
    expect(roleChangeProblem(one, "s1", "__proto__" as UserRole)).toBeDefined();
    expect(roleChangeProblem(one, "ghost", "qc")).toBeDefined();
  });

  it("emailTaken: case-insensitive and trimmed; the same person is excepted", () => {
    expect(emailTaken(one, "F1@ENZI.EXAMPLE")).toBe(true);
    expect(emailTaken(one, "  f1@enzi.example  ")).toBe(true);
    expect(emailTaken(one, "f1@enzi.example", "f1")).toBe(false);
    expect(emailTaken(one, "new@enzi.example")).toBe(false);
    expect(emailTaken([], "f1@enzi.example")).toBe(false);
  });

  it("AccountSchema: required fields and a valid email", () => {
    const ok = { id: "x", createdAt: "", updatedAt: "", name: "N", role: "qc", email: "n@enzi.example", password: "p", status: "active" };
    expect(AccountSchema.safeParse(ok).success).toBe(true);
    for (const bad of [{ name: "" }, { email: "" }, { email: "no-at-sign" }, { email: "a b@c.de" }, { password: "" }, { status: "paused" }, { role: "admin" }]) {
      expect(AccountSchema.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
