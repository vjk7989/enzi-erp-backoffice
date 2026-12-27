import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, AccountSchema, ROLES, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";
import { canEditPrice, canRaise, canTransition } from "./procurement/purchase-order";
import { canPostReceipt } from "./procurement/receipt";
import { BUYER_ROLES, isBuyer } from "./procurement/requisition";
import { canRaiseReturn, canSettleReturn } from "./procurement/return-note";
import { canActOnSlot } from "./procurement/sample";
import { canDecideInvoice, canMatchInvoice } from "./procurement/supplier-invoice";

const actor = (role: UserRole) => ({ id: "u", name: "U", role });
const allowed = (key: string) => USER_ROLES.filter((r) => can({ role: r }, key));

describe("roles", () => {
  it("describes every role once, with a one-line description", () => {
    expect(ROLES.map((r) => r.id)).toEqual([...USER_ROLES]);
    for (const r of ROLES) expect(r.description.trim()).not.toBe("");
  });
});

describe("the matrix reproduces today's rules in the domain", () => {
  const same = (key: string, rule: (r: UserRole) => boolean) =>
    it(`${key} agrees with the existing check for every role`, () => {
      for (const r of USER_ROLES) expect(can({ role: r }, key), `${key} / ${r}`).toBe(rule(r));
    });
  same("po.raise", (r) => canRaise({ role: r }));
  same("po.transition", (r) => canTransition({ status: "draft", lines: [{}] as never }, "sent", { role: r }));
  same("po.changePrice", (r) => canEditPrice({ status: "confirmed" }, { role: r }));
  same("receipt.post", (r) => canPostReceipt({ role: r }));
  same("invoice.match", (r) => canMatchInvoice({ role: r }));
  same("invoice.decide", (r) => canDecideInvoice({ role: r }));
  same("return.raise", (r) => canRaiseReturn({ role: r }));
  same("return.settle", (r) => canSettleReturn({ role: r }));
  same("sample.approveDesigner", (r) => canActOnSlot({ role: r }, "designer"));
  same("sample.approveFounder", (r) => canActOnSlot({ role: r }, "founder"));
  same("requisition.approve", (r) => isBuyer(actor(r)));
  same("quote.manage", (r) => isBuyer(actor(r)));
  same("quote.award", (r) => isBuyer(actor(r)));
  same("sample.manage", (r) => isBuyer(actor(r)));
  it("buyers are sourcing and the founder", () => expect([...BUYER_ROLES].sort()).toEqual(["founder", "sourcing"]));
});

describe("the earlier four actions are unchanged", () => {
  it("po.raise, po.changePrice, sample.approve, stock.adjust", () => {
    expect(allowed("po.raise").sort()).toEqual(["founder", "sourcing"]);
    expect(allowed("po.changePrice")).toEqual(["founder"]);
    expect(allowed("sample.approve").sort()).toEqual(["designer", "founder"]);
    expect(allowed("stock.adjust").sort()).toEqual(["finance", "founder", "sourcing"]);
  });
});

describe("requisition.override and attention.seeAll (ADR-030 follow-up)", () => {
  it("requisition.override is the founder's; attention.seeAll is the founder's and the auditor's", () => {
    expect(allowed("requisition.override")).toEqual(["founder"]);
    expect(allowed("attention.seeAll").sort()).toEqual(["auditor", "founder"]);
  });
});

describe("can", () => {
  it("says no to no user, an unknown action and an unknown role", () => {
    expect(can(undefined, "po.raise")).toBe(false);
    expect(can(null, "po.raise")).toBe(false);
    expect(can({ role: "founder" }, "po.delete")).toBe(false);
    expect(can({ role: "founder" }, "")).toBe(false);
    expect(can({ role: "admin" as UserRole }, "po.raise")).toBe(false);
    expect(can({ role: "founder" }, "toString")).toBe(false);
  });
  it("says no to an inactive user, yes to an active or unmarked one", () => {
    expect(can({ role: "founder", status: "inactive" }, "po.raise")).toBe(false);
    expect(can({ role: "founder", status: "active" }, "po.raise")).toBe(true);
    expect(can({ role: "founder" }, "po.raise")).toBe(true);
  });
  it("the auditor can do nothing but see everyone's items and read the audit trail", () => {
    for (const a of ACTIONS) expect(can({ role: "auditor" }, a.key), a.key).toBe(["attention.seeAll", "audit.view"].includes(a.key));
  });
  it("wave G actions: founder-only promotions, cases for support, audit for the auditor, none for store", () => {
    expect(allowed("promotion.manage")).toEqual(["founder"]);
    expect(allowed("case.manage")).toEqual(["founder", "support"]);
    expect(allowed("audit.view")).toEqual(["founder", "auditor"]);
    for (const k of ["promotion.manage", "case.manage", "audit.view"]) expect(can({ role: "store" }, k), k).toBe(false);
  });
  it("only the founder manages users", () => expect(allowed("users.manage")).toEqual(["founder"]));
  it("action keys are unique and each belongs to a known area", () => {
    expect(new Set(ACTIONS.map((a) => a.key)).size).toBe(ACTIONS.length);
    const areas = new Set<string>(AREAS.map((a) => a.id));
    for (const a of ACTIONS) expect(areas.has(a.area), a.key).toBe(true);
  });
});

describe("canSee", () => {
  it("the auditor sees Buying, Reports, Selling and Making", () => {
    expect(canSee({ role: "auditor" }, "buying")).toBe(true);
    expect(canSee({ role: "auditor" }, "reports")).toBe(true);
    expect(canSee({ role: "auditor" }, "selling")).toBe(true);
    expect(canSee({ role: "auditor" }, "making")).toBe(true);
  });
  it("every role but the store manager, customer service and HR sees Buying; the founder sees every area", () => {
    for (const r of USER_ROLES.filter((x) => x !== "store" && x !== "support" && x !== "hr")) expect(canSee({ role: r }, "buying")).toBe(true);
    for (const a of AREAS) expect(canSee({ role: "founder" }, a.id)).toBe(true);
  });
  it("says no to no user, an unknown area and an inactive user", () => {
    expect(canSee(undefined, "buying")).toBe(false);
    expect(canSee({ role: "founder" }, "nowhere")).toBe(false);
    expect(canSee({ role: "founder", status: "inactive" }, "buying")).toBe(false);
  });
});

describe("AccountSchema", () => {
  const ok = { id: "u", createdAt: "", updatedAt: "", name: "A", role: "founder", email: "a@enzi.example", password: "x", status: "active" };
  it("needs a valid email, a password and a status", () => {
    expect(AccountSchema.safeParse(ok).success).toBe(true);
    expect(AccountSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, password: "" }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, password: "   " }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, password: " a b " }).success).toBe(true);
    expect(AccountSchema.safeParse({ ...ok, status: "gone" }).success).toBe(false);
  });
});

import { deactivateProblem, emailTaken, roleChangeProblem } from "./access";

describe("managing accounts", () => {
  const accounts = [
    { id: "f1", role: "founder" as const, status: "active" as const, email: "F1@enzi.example" },
    { id: "f2", role: "founder" as const, status: "inactive" as const, email: "f2@enzi.example" },
    { id: "s1", role: "sourcing" as const, status: "active" as const, email: "s1@enzi.example" },
  ];
  it("cannot switch off yourself or the last active founder, but can switch off others", () => {
    expect(deactivateProblem(accounts, "s1", "f1")).toBeUndefined();
    expect(deactivateProblem(accounts, "s1", "s1")).toMatch(/your own/);
    expect(deactivateProblem(accounts, "f1", "s1")).toMatch(/active founder/);
    expect(deactivateProblem(accounts, "nope", "f1")).toMatch(/not in the list/);
  });
  it("two active founders can lose one", () => {
    const two = accounts.map((a) => (a.id === "f2" ? { ...a, status: "active" as const } : a));
    expect(deactivateProblem(two, "f1", "f2")).toBeUndefined();
  });
  it("the last active founder keeps the role; others can change", () => {
    expect(roleChangeProblem(accounts, "f1", "finance")).toMatch(/active founder/);
    expect(roleChangeProblem(accounts, "f1", "founder")).toBeUndefined();
    expect(roleChangeProblem(accounts, "s1", "auditor")).toBeUndefined();
    expect(roleChangeProblem(accounts, "s1", "admin" as never)).toMatch(/one of the roles/);
  });
  it("matches an email in any letter case and ignores the person being edited", () => {
    expect(emailTaken(accounts, " f1@ENZI.example ")).toBe(true);
    expect(emailTaken(accounts, "new@enzi.example")).toBe(false);
    expect(emailTaken(accounts.map((a) => ({ ...a })), "f1@enzi.example", "f1")).toBe(false);
  });
});

describe("buying masters (ADR-030 decision)", () => {
  it("suppliers, materials and contracts are for sourcing and the founder only; stricter than the ungated screens today", () => {
    for (const key of ["supplier.manage", "material.manage", "contract.manage"]) {
      expect(USER_ROLES.filter((r) => can({ role: r }, key)).sort(), key).toEqual(["founder", "sourcing"]);
    }
  });
});
