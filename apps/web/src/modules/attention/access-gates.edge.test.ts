// S1.20.4c edges: Today/Needs attention item actions come from can(); attention.seeAll widens whose items you see,
// and the auditor's view is links only (ADR-030 addendum 2). Expectations are read from the ACTIONS/ROLES matrix.
import { ROLES, can } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Sample } from "@enzi/domain/procurement/sample";
import { describe, expect, it } from "vitest";

import { comingUp } from "./coming-up";
import { buildAttention, itemsFor, seesEveryonesItems, type Attention, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10";
const person = (role: UserRole): Person => ({ id: `u-${role}`, name: `Name ${role}`, role });
const users: Person[] = ROLES.map((r) => person(r.id));
const allows = (role: UserRole, key: string) => can({ role, status: "active" }, key);
const ROLE_IDS = ROLES.map((r) => r.id);

const req = (over: Partial<Requisition> = {}): Requisition =>
  ({ id: "r1", number: "REQ-1", reason: "Jersey", status: "submitted", requestedBy: "u-designer", lines: [{}], neededBy: "2027-01-05", history: [{ at: "2026-12-09T09:00:00Z", by: "K", text: "x" }], ...over }) as unknown as Requisition;
const rfq = (over: Partial<Rfq> = {}): Rfq =>
  ({ id: "q1", number: "RFQ-1", title: "Terry", status: "quotes-in", supplierIds: ["a", "b"], quotes: [{}], dueDate: "2026-12-12", ...over }) as unknown as Rfq;
const sample = (over: Partial<Sample> = {}): Sample =>
  ({ id: "s1", number: "SMP-000001", materialId: "m1", supplierId: "s1", round: 1, requestedAt: "2026-12-01", status: "received", approvals: {}, history: [{ at: "2026-12-08T10:00:00.000Z", by: "A", text: "x" }], ...over }) as unknown as Sample;
const latePo = (over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: "late",
    number: "PO-IN-000001",
    status: "confirmed",
    supplierId: "s1",
    purpose: "Pace Tee",
    ownerId: "u-sourcing",
    currency: "INR",
    lines: [{ id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-01", receivedQty: 0, invoicedQty: 0 }],
    history: [],
    ...over,
  }) as unknown as PurchaseOrder;

const data = (over: Partial<AttentionData> = {}): AttentionData => ({
  pos: [],
  rfqs: [],
  samples: [],
  requisitions: [],
  contractItems: [],
  users,
  supplierName: () => "Shree Textiles",
  materialName: () => "Core jersey",
  ...over,
});

const only = (d: AttentionData, u: Person) => {
  const items = buildAttention(d, u, TODAY);
  expect(items).toHaveLength(1);
  return items[0]!;
};
const labels = (i: Attention) => i.actions.map((a) => a.label);
const runs = (i: Attention) => i.actions.filter((a) => a.run !== undefined);

describe("item actions appear only when can() allows", () => {
  it.each(ROLE_IDS)("%s: 'Approve this requisition' iff requisition.approve", (role) => {
    const i = only(data({ requisitions: [req()] }), person(role));
    expect(labels(i).includes("Approve this requisition")).toBe(allows(role, "requisition.approve"));
    expect(runs(i).some((a) => a.run === "approve-requisition")).toBe(allows(role, "requisition.approve"));
    expect(labels(i)).toContain("Open the requisition");
  });

  it.each(ROLE_IDS)("%s: 'Compare the quotes' iff quote.award, otherwise a link to the request", (role) => {
    const i = only(data({ rfqs: [rfq()] }), person(role));
    expect(labels(i).includes("Compare the quotes")).toBe(allows(role, "quote.award"));
    expect(labels(i).includes("Open the request")).toBe(!allows(role, "quote.award"));
  });

  it.each(ROLE_IDS)("%s: designer-slot approve iff sample.approveDesigner, founder-slot approve iff sample.approveFounder", (role) => {
    const atDesigner = only(data({ samples: [sample()] }), person(role));
    expect(labels(atDesigner).includes("Approve as designer")).toBe(allows(role, "sample.approveDesigner"));
    expect(labels(atDesigner).includes("Approve as founder")).toBe(false);
    const atFounder = only(data({ samples: [sample({ status: "designer-approved" })] }), person(role));
    expect(labels(atFounder).includes("Approve as founder")).toBe(allows(role, "sample.approveFounder"));
    expect(labels(atFounder).includes("Approve as designer")).toBe(false);
  });

  it.each(ROLE_IDS)("%s: 'Record a delivery' on a late order iff receipt.post", (role) => {
    const i = only(data({ pos: [latePo()] }), person(role));
    expect(labels(i).includes("Record a delivery")).toBe(allows(role, "receipt.post"));
  });
});

describe("attention.seeAll: whose items you see", () => {
  const d = data({ requisitions: [req()], rfqs: [rfq()], samples: [sample(), sample({ id: "s2", status: "designer-approved" })], pos: [latePo()] });

  it.each(ROLE_IDS)("%s sees everyone's items iff attention.seeAll, otherwise only their own", (role) => {
    const u = person(role);
    const all = buildAttention(d, u, TODAY);
    const mine = itemsFor(all, u);
    expect(seesEveryonesItems(u)).toBe(allows(role, "attention.seeAll"));
    if (allows(role, "attention.seeAll")) expect(mine).toEqual(all);
    else expect(mine.every((i) => i.ownerId === u.id)).toBe(true);
  });

  it("an empty list stays empty for everyone", () => {
    for (const u of users) expect(itemsFor([], u)).toEqual([]);
  });

  it("an inactive founder does not see everyone's items", () => {
    const off = { ...person("founder"), status: "inactive" as const };
    const all = buildAttention(d, off, TODAY);
    expect(seesEveryonesItems(off)).toBe(false);
    expect(itemsFor(all, off).every((i) => i.ownerId === off.id)).toBe(true);
  });

  it("an inactive founder gets no item actions that change data", () => {
    const off = { ...person("founder"), status: "inactive" as const };
    for (const i of buildAttention(d, off, TODAY)) {
      expect(runs(i), i.id).toEqual([]);
      for (const a of i.actions) expect(a.href ?? "", `${i.id} ${a.label}`).not.toMatch(/\/new\b/);
    }
  });

  it("a role change mid-session moves the view: sourcing → auditor sees all, auditor → qc sees only their own", () => {
    const u: Person = person("sourcing");
    const all = buildAttention(d, u, TODAY);
    const before = itemsFor(all, u).length;
    u.role = "auditor";
    expect(itemsFor(all, u)).toHaveLength(all.length);
    expect(all.length).toBeGreaterThan(before);
    u.role = "qc";
    expect(itemsFor(all, u).every((i) => i.ownerId === u.id)).toBe(true);
  });
});

describe("the auditor's Today: everyone's items, read-only", () => {
  const anil = person("auditor");
  const d = data({ requisitions: [req()], rfqs: [rfq()], samples: [sample(), sample({ id: "s2", status: "designer-approved" })], pos: [latePo()] });

  it("sees every item there is, owned by other people", () => {
    const all = buildAttention(d, anil, TODAY);
    expect(all.length).toBeGreaterThanOrEqual(5);
    const mine = itemsFor(all, anil);
    expect(mine).toHaveLength(all.length);
    expect(mine.some((i) => i.ownerId !== anil.id)).toBe(true);
  });

  it("no item carries an action that runs; every action is a link", () => {
    for (const i of itemsFor(buildAttention(d, anil, TODAY), anil)) {
      expect(runs(i), i.id).toEqual([]);
      for (const a of i.actions) expect(a.href, `${i.id} ${a.label}`).toBeTruthy();
    }
  });

  it("no link leads to a create page (receipts, returns, new orders)", () => {
    for (const i of itemsFor(buildAttention(d, anil, TODAY), anil)) {
      for (const a of i.actions) expect(a.href!, `${i.id} ${a.label}`).not.toMatch(/\/new\b/);
    }
  });

  it("no data-changing button labels: approve, compare-and-award, record a delivery", () => {
    const all = itemsFor(buildAttention(d, anil, TODAY), anil).flatMap(labels);
    for (const l of all) expect(l).not.toMatch(/^(Approve|Compare the quotes|Record a delivery|Accept|Ask .* for a credit note)/);
  });
});

describe("Coming up this week follows attention.seeAll", () => {
  const po = (id: string, ownerId: string): PurchaseOrder =>
    ({
      id,
      number: id,
      status: "confirmed",
      supplierId: "s1",
      ownerId,
      lines: [{ id: "l", materialId: "m", qty: 100, uom: "m", rate: 1, taxPct: 0, tolerancePct: 0, dueDate: "2026-12-12", receivedQty: 0, invoicedQty: 0 }],
    }) as unknown as PurchaseOrder;
  const run = (u: Pick<Person, "id" | "role">) =>
    comingUp({ pos: [po("a", "u-sourcing"), po("b", "u-someone")], contracts: [], supplierName: () => "Shree", materialName: () => "Jersey" }, u as Person, TODAY).map((x) => x.id);

  it.each(ROLE_IDS)("%s sees everyone's orders iff attention.seeAll", (role) => {
    const ids = run(person(role));
    if (allows(role, "attention.seeAll")) expect(ids.sort()).toEqual(["a-l", "b-l"]);
    else expect(ids).toEqual(role === "sourcing" ? ["a-l"] : []);
  });

  it("an inactive founder sees only their own (none here)", () => {
    expect(run({ ...person("founder"), status: "inactive" } as Person)).toEqual([]);
  });
});
