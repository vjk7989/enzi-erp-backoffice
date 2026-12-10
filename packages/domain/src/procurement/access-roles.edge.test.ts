// S1.20.4a edge: every buying helper answers exactly what the access matrix says (ADR-030), role by role and status by
// status, with the per-record rules still on top. Nobody, and a switched-off account, can do nothing.
import { describe, expect, it } from "vitest";
import { can, ROLES } from "../access";
import type { UserRole } from "../masters";
import { applyTransition, canEditPrice, canRaise, canTransition, PO_STATUSES, type PoLine, type PoStatus, type PurchaseOrder } from "./purchase-order";
import { canPostReceipt, postReceipt, receiptProblems, type Receipt } from "./receipt";
import { acknowledgeReturn, canRaiseReturn, canSettleReturn, RETURN_STATUSES, settleReturn, type ReturnStatus } from "./return-note";
import { canDecideInvoice, canMatchInvoice, INVOICE_STATUSES, matchInvoice, releaseInvoice, runMatch, transitionInvoice, type InvoiceStatus, type SupplierInvoice } from "./supplier-invoice";

const ROLE_IDS = ROLES.map((r) => r.id);
const AT = "2026-12-10T09:00:00.000Z";
const actor = (role: UserRole, status?: "active" | "inactive") => ({ id: `usr-${role}`, name: `A ${role}`, role, ...(status ? { status } : {}) });
const ctx = (role: UserRole, status?: "active" | "inactive") => ({ user: actor(role, status), at: AT }) as never;

const poLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "l1",
  materialId: "mat-jer-ember",
  qty: 1000,
  uom: "m",
  rate: 300,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-20",
  receivedQty: 0,
  invoicedQty: 0,
  ...over,
});
const po = (status: PoStatus, lines: PoLine[] = [poLine()]): PurchaseOrder => ({
  id: "po1",
  createdAt: "t",
  updatedAt: "t",
  number: "PO-IN-000300",
  status,
  companyId: "co-in",
  supplierId: "sup-shree",
  deliverToId: "loc-kavya",
  currency: "INR",
  fxRate: 1,
  paymentTerms: "",
  purpose: "",
  ownerId: "usr-aditi",
  orderDate: "2026-12-01",
  lines,
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  notes: "",
  history: [],
});
const receipt = (status: Receipt["status"] = "draft", qty = 100): Receipt => ({
  id: "rc1",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000100",
  status,
  poId: "po1",
  locationId: "loc-kavya",
  receivedOn: "2026-12-10",
  receivedBy: "usr-rajesh",
  notes: "",
  lines: [{ poLineId: "l1", materialId: "mat-jer-ember", uom: "m", qty, qc: "awaiting-inspection" }],
  history: [],
});
const invoice = (status: InvoiceStatus, over: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "i1",
  createdAt: "t",
  updatedAt: "t",
  number: "INV-000100",
  supplierRef: "ST-1",
  poId: "po1",
  supplierId: "sup-shree",
  invoiceDate: "2026-12-04",
  dueDate: "2027-01-18",
  status,
  lines: [{ poLineId: "l1", materialId: "mat-jer-ember", uom: "m", qty: 100, rate: 300 }],
  history: [],
  ...over,
});

const ROLE_ERRORS = {
  receipt: "Only warehouse, sourcing or the founder can post a receipt.",
  match: "Only sourcing, finance or the founder can match an invoice.",
  decide: "Only finance or the founder can do that.",
  settle: "Only sourcing, finance or the founder can do that.",
};

/* ---------- plain helpers equal can() ---------- */

const PLAIN = [
  ["canRaise", canRaise, "po.raise"],
  ["canPostReceipt", canPostReceipt, "receipt.post"],
  ["canMatchInvoice", canMatchInvoice, "invoice.match"],
  ["canDecideInvoice", canDecideInvoice, "invoice.decide"],
  ["canRaiseReturn", canRaiseReturn, "return.raise"],
  ["canSettleReturn", canSettleReturn, "return.settle"],
] as const;

describe("role helpers equal can() for every role", () => {
  const cases = ROLE_IDS.flatMap((role) => PLAIN.map(([name, fn, key]) => [role, name, fn, key] as const));
  it.each(cases)("%s · %s", (role, _name, fn, key) => {
    expect((fn as (u: { role: UserRole }) => boolean)({ role })).toBe(can({ role }, key));
    // An explicitly active account answers the same as one with no status.
    expect((fn as (u: { role: UserRole; status: "active" }) => boolean)({ role, status: "active" })).toBe(can({ role }, key));
  });

  it("the matrix itself has the expected members for the keys used here (finance and warehouse raise returns; only three settle)", () => {
    const who = (key: string) => ROLE_IDS.filter((role) => can({ role }, key));
    expect(who("po.raise").sort()).toEqual(["founder", "sourcing"]);
    expect(who("po.transition").sort()).toEqual(["founder", "sourcing"]);
    expect(who("po.changePrice")).toEqual(["founder"]);
    expect(who("receipt.post").sort()).toEqual(["founder", "sourcing", "warehouse"]);
    expect(who("invoice.match").sort()).toEqual(["finance", "founder", "sourcing"]);
    expect(who("invoice.decide").sort()).toEqual(["finance", "founder"]);
    expect(who("return.raise").sort()).toEqual(["finance", "founder", "sourcing", "warehouse"]);
    expect(who("return.settle").sort()).toEqual(["finance", "founder", "sourcing"]);
  });
});

/* ---------- price ---------- */

describe("canEditPrice: draft follows po.raise, every later status follows po.changePrice", () => {
  const cases = ROLE_IDS.flatMap((role) => PO_STATUSES.map((status) => [role, status] as const));
  it.each(cases)("%s on a %s order", (role, status) => {
    const key = status === "draft" ? "po.raise" : "po.changePrice";
    expect(canEditPrice({ status }, { role })).toBe(can({ role }, key));
  });

  it("named cases: draft + sourcing yes, sent + sourcing no, sent + founder yes, auditor never", () => {
    expect(canEditPrice({ status: "draft" }, { role: "sourcing" })).toBe(true);
    expect(canEditPrice({ status: "sent" }, { role: "sourcing" })).toBe(false);
    expect(canEditPrice({ status: "sent" }, { role: "founder" })).toBe(true);
    for (const status of PO_STATUSES) expect(canEditPrice({ status }, { role: "auditor" }), status).toBe(false);
  });
});

/* ---------- transitions ---------- */

describe("canTransition: po.transition first, then the status graph", () => {
  const cases = ROLE_IDS.flatMap((role) => PO_STATUSES.flatMap((from) => PO_STATUSES.map((to) => [role, from, to] as const)));
  it.each(cases)("%s: %s → %s", (role, from, to) => {
    const order = po(from);
    const got = canTransition(order, to, { role });
    if (!can({ role }, "po.transition")) expect(got).toBe(false);
    // Among allowed roles the answer depends only on the record, so it equals the founder's.
    else expect(got).toBe(canTransition(order, to, { role: "founder" }));
  });

  it("sending an order with no lines is refused even for the founder; with a line it is allowed", () => {
    expect(canTransition(po("draft", []), "sent", { role: "founder" })).toBe(false);
    expect(canTransition(po("draft"), "sent", { role: "founder" })).toBe(true);
  });

  it.each(ROLE_IDS.filter((r) => !can({ role: r }, "po.transition")))("applyTransition throws for %s even on a legal move", (role) => {
    expect(() => applyTransition(po("draft"), "sent", actor(role), AT)).toThrow(/Cannot move/);
  });
});

/* ---------- receipts ---------- */

describe("receiptProblems / postReceipt follow receipt.post, status first", () => {
  it.each(ROLE_IDS)("%s on a draft receipt against a shipped order", (role) => {
    const problems = receiptProblems(receipt("draft"), po("shipped"), { role });
    if (can({ role }, "receipt.post")) expect(problems).toEqual([]);
    else expect(problems).toEqual([ROLE_ERRORS.receipt]);
  });

  it.each(ROLE_IDS)("%s on a posted receipt is told it is posted, whatever the role", (role) => {
    expect(receiptProblems(receipt("posted"), po("shipped"), { role })).toEqual(["This receipt is already posted."]);
  });

  it.each(ROLE_IDS)("%s on a draft against a draft order: the role check comes before the order status", (role) => {
    const problems = receiptProblems(receipt("draft"), po("draft"), { role });
    expect(problems).toHaveLength(1);
    if (can({ role }, "receipt.post")) expect(problems[0]).toMatch(/cannot take a delivery/);
    else expect(problems[0]).toBe(ROLE_ERRORS.receipt);
  });

  it.each(ROLE_IDS.filter((r) => !can({ role: r }, "receipt.post")))("postReceipt throws for %s and changes nothing", (role) => {
    const order = po("shipped");
    expect(() => postReceipt(receipt("draft"), order, actor(role), AT)).toThrow(ROLE_ERRORS.receipt);
    expect(order.lines[0].receivedQty).toBe(0);
  });

  it("the warehouse posts a delivery (no longer needs to be a raiser)", () => {
    const r = postReceipt(receipt("draft"), po("shipped"), actor("warehouse"), AT);
    expect(r.receipt.status).toBe("posted");
    expect(r.po.lines[0].receivedQty).toBe(100);
  });
});

/* ---------- invoices ---------- */

describe("invoice rules follow invoice.match and invoice.decide, then the status", () => {
  const match = matchInvoice({ lines: [poLine({ receivedQty: 100 })] }, invoice("draft"));

  const matchCases = ROLE_IDS.flatMap((role) => INVOICE_STATUSES.map((s) => [role, s] as const));
  it.each(matchCases)("runMatch: %s on a %s invoice", (role, status) => {
    const r = runMatch(invoice(status), match, ctx(role));
    if (!can({ role }, "invoice.match")) expect(r).toEqual({ ok: false, error: ROLE_ERRORS.match });
    else expect(r.ok).toBe(status === "draft");
  });

  const decideCases = ROLE_IDS.flatMap((role) =>
    INVOICE_STATUSES.flatMap((s) => (["approved", "paid", "on-hold"] as const).map((to) => [role, s, to] as const)),
  );
  it.each(decideCases)("transitionInvoice: %s moves a %s invoice to %s", (role, status, to) => {
    const r = transitionInvoice(invoice(status), to, ctx(role), { note: "agreed with supplier" });
    if (!can({ role }, "invoice.decide")) expect(r).toEqual({ ok: false, error: ROLE_ERRORS.decide });
    else expect(r.ok).toBe(transitionInvoice(invoice(status), to, ctx("founder"), { note: "agreed with supplier" }).ok);
  });

  it.each(ROLE_IDS)("releaseInvoice: %s on an on-hold and on a matched invoice", (role) => {
    const held = releaseInvoice(invoice("on-hold", { heldFrom: "matched", holdReason: "x" }), ctx(role));
    const notHeld = releaseInvoice(invoice("matched"), ctx(role));
    if (!can({ role }, "invoice.decide")) {
      expect(held).toEqual({ ok: false, error: ROLE_ERRORS.decide });
      expect(notHeld).toEqual({ ok: false, error: ROLE_ERRORS.decide });
    } else {
      expect(held.ok).toBe(true);
      expect(notHeld).toEqual({ ok: false, error: "This invoice is not on hold." });
    }
  });

  it("canMatchInvoice / canDecideInvoice say no to a role the matrix does not know", () => {
    expect(canMatchInvoice({ role: "admin" })).toBe(false);
    expect(canDecideInvoice({ role: "" })).toBe(false);
  });
});

/* ---------- returns ---------- */

describe("acknowledge and settle share return.settle; raise is separate", () => {
  const cases = ROLE_IDS.flatMap((role) => RETURN_STATUSES.map((s) => [role, s] as const));
  it.each(cases)("%s on a %s note", (role, status: ReturnStatus) => {
    const n = { status, history: [] };
    const ack = acknowledgeReturn(n, ctx(role));
    const settle = settleReturn(n, ctx(role));
    if (!can({ role }, "return.settle")) {
      expect(ack).toEqual({ ok: false, error: ROLE_ERRORS.settle });
      expect(settle).toEqual({ ok: false, error: ROLE_ERRORS.settle });
    } else {
      expect(ack.ok).toBe(status === "raised");
      expect(settle.ok).toBe(status === "acknowledged");
    }
  });

  it("the warehouse may raise a note but neither acknowledge nor settle it", () => {
    expect(canRaiseReturn({ role: "warehouse" })).toBe(true);
    expect(canSettleReturn({ role: "warehouse" })).toBe(false);
    expect(acknowledgeReturn({ status: "raised", history: [] }, ctx("warehouse")).ok).toBe(false);
  });

  it("finance may raise and settle; designer, qc and auditor may do neither", () => {
    expect([canRaiseReturn({ role: "finance" }), canSettleReturn({ role: "finance" })]).toEqual([true, true]);
    for (const role of ["designer", "qc", "auditor"] as const) expect([canRaiseReturn({ role }), canSettleReturn({ role })], role).toEqual([false, false]);
  });
});

/* ---------- nobody and switched-off accounts ---------- */

describe("null, undefined and inactive users can do nothing", () => {
  const nobodies: Array<[string, { role: UserRole; status?: "inactive" } | null | undefined]> = [
    ["null", null],
    ["undefined", undefined],
    ...ROLE_IDS.map((role) => [`inactive ${role}`, { role, status: "inactive" as const }] as [string, { role: UserRole; status: "inactive" }]),
  ];

  it.each(nobodies)("%s: every helper says no, on every status", (_label, u) => {
    for (const [, fn] of PLAIN) expect((fn as (x: typeof u) => boolean)(u)).toBe(false);
    for (const status of PO_STATUSES) {
      expect(canEditPrice({ status }, u)).toBe(false);
      for (const to of PO_STATUSES) expect(canTransition(po(status), to, u)).toBe(false);
    }
  });

  it("an inactive founder is refused by every rule that takes a context or a user", () => {
    const off = actor("founder", "inactive");
    const c = ctx("founder", "inactive");
    expect(() => applyTransition(po("draft"), "sent", off, AT)).toThrow();
    expect(receiptProblems(receipt("draft"), po("shipped"), off)).toEqual([ROLE_ERRORS.receipt]);
    expect(() => postReceipt(receipt("draft"), po("shipped"), off, AT)).toThrow(ROLE_ERRORS.receipt);
    expect(runMatch(invoice("draft"), matchInvoice({ lines: [poLine({ receivedQty: 100 })] }, invoice("draft")), c).ok).toBe(false);
    expect(transitionInvoice(invoice("matched"), "approved", c).ok).toBe(false);
    expect(releaseInvoice(invoice("on-hold", { heldFrom: "matched" }), c).ok).toBe(false);
    expect(acknowledgeReturn({ status: "raised", history: [] }, c).ok).toBe(false);
    expect(settleReturn({ status: "acknowledged", history: [] }, c).ok).toBe(false);
  });

  it("receiptProblems with no user names the role reason, but a posted receipt still says posted first", () => {
    expect(receiptProblems(receipt("draft"), po("shipped"), null)).toEqual([ROLE_ERRORS.receipt]);
    expect(receiptProblems(receipt("posted"), po("shipped"), undefined)).toEqual(["This receipt is already posted."]);
  });
});
