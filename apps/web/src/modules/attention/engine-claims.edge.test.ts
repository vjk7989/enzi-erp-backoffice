import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { canRaiseReturn, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { INVOICE_STATUSES, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildAttention, itemsFor, type Attention, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10"; // a Thursday
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi Rao", role: "sourcing" };
const kabir: Person = { id: "u-k", name: "Kabir Menon", role: "designer" };
const meera: Person = { id: "u-m", name: "Meera Iyer", role: "qc" };
const farah: Person = { id: "u-fa", name: "Farah Khan", role: "finance" };
const rajesh: Person = { id: "u-r", name: "Rajesh Patil", role: "warehouse" };
const users = [founder, aditi, kabir, meera, farah, rajesh];

type Line = PurchaseOrder["lines"][number];
const line = (over: Partial<Line> = {}): Line =>
  ({ id: "l1", materialId: "m1", qty: 1200, uom: "m", rate: 312, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 1080, invoicedQty: 0, ...over }) as Line;

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: "po1",
    createdAt: "t",
    updatedAt: "t",
    number: "PO-IN-000212",
    status: "partly-received",
    companyId: "co-in",
    supplierId: "s1",
    deliverToId: "l1",
    currency: "INR",
    fxRate: 1,
    paymentTerms: "",
    purpose: "Pace Tee",
    ownerId: aditi.id,
    orderDate: "2026-11-01",
    lines: [line()],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    notes: "",
    history: [],
    ...over,
  }) as PurchaseOrder;

/** A note claiming `qty` against one order line; several lines via `claims`. */
const note = (over: Partial<ReturnNote> & { qty?: number; lineId?: string; claims?: [string | undefined, number][] } = {}): ReturnNote => {
  const { qty = 120, lineId = "l1", claims, ...rest } = over;
  const pairs: [string | undefined, number][] = claims ?? [[lineId, qty]];
  return {
    id: "n1",
    createdAt: "t",
    updatedAt: "t",
    number: "CNR-000001",
    type: "credit-note-request",
    supplierId: "s1",
    poId: "po1",
    reason: "Short",
    currency: "INR",
    fxRate: 1,
    status: "raised",
    raisedOn: "2026-12-09",
    history: [{ at: "2026-12-09T10:00:00.000Z", by: "Aditi Rao", text: "raised" }],
    lines: pairs.map(([poLineId, q]) => ({ poLineId, description: "Jersey", qty: q, uom: "m", rate: 312, taxPct: 5 })),
    ...rest,
  } as ReturnNote;
};

const invoice = (over: Partial<SupplierInvoice> = {}): SupplierInvoice =>
  ({
    id: "i1",
    createdAt: "t",
    updatedAt: "t",
    number: "INV-000001",
    supplierRef: "ST-2291",
    poId: "po1",
    supplierId: "s1",
    invoiceDate: "2026-12-04",
    dueDate: "2026-12-30",
    status: "difference",
    lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 1200, rate: 312 }],
    history: [],
    ...over,
  }) as SupplierInvoice;

const data = (over: Partial<AttentionData> = {}): AttentionData => ({
  pos: [po()],
  rfqs: [],
  samples: [],
  requisitions: [],
  contractItems: [],
  users,
  supplierName: () => "Shree Textiles",
  materialName: (id) => (id === "m2" ? "Rib collar" : "Core jersey"),
  ...over,
});

const build = (over: Partial<AttentionData> = {}, who: Person = aditi, today = TODAY) => buildAttention(data(over), who, today);
const short = (items: Attention[]) => items.find((i) => i.kind === "short-delivery");
const shortBy = (i: Attention) => i.facts.find((f) => f.label === "Short by");
const ofKind = (items: Attention[], kind: Attention["kind"]) => items.filter((i) => i.kind === kind);

afterEach(() => vi.useRealTimers());

/* ---------- AC 1: a short delivery leaves once its whole shortfall is claimed ---------- */

describe("short on arrival: claims by debit notes and credit note requests", () => {
  it("no returns at all, or an empty list, keeps the full shortfall with its money and no 'already claimed'", () => {
    for (const returns of [undefined, []]) {
      const i = short(build({ returns }))!;
      expect(i.title).toBe("The Core jersey from Shree Textiles arrived 120 m short");
      expect(shortBy(i)).toMatchObject({ value: "120 m", sub: "₹37,440" });
    }
  });

  it("a claim exactly equal to the shortfall removes the item (boundary)", () => {
    expect(short(build({ returns: [note({ qty: 120 })] }))).toBeUndefined();
  });

  it("one metre less than the shortfall keeps the item, 1 m short and 119 m already claimed (other side of the boundary)", () => {
    const i = short(build({ returns: [note({ qty: 119 })] }))!;
    expect(i.title).toBe("The Core jersey from Shree Textiles arrived 1 m short");
    expect(shortBy(i)).toMatchObject({ value: "1 m", sub: "119 m already claimed", highlight: true });
  });

  it("a debit note and a credit note request together that exactly cover it remove the item", () => {
    expect(short(build({ returns: [note({ qty: 70 }), note({ id: "n2", number: "DN-000001", type: "debit-note", qty: 50 })] }))).toBeUndefined();
  });

  it("two debit notes alone that cover it remove the item", () => {
    const dn = (id: string, qty: number) => note({ id, number: id, type: "debit-note", qty });
    expect(short(build({ returns: [dn("d1", 60), dn("d2", 60)] }))).toBeUndefined();
  });

  it("a partial claim shows the remaining quantity in the title, the fact and the credit note value", () => {
    const i = short(build({ returns: [note({ qty: 70 })] }))!;
    expect(i.title).toBe("The Core jersey from Shree Textiles arrived 50 m short");
    expect(shortBy(i)).toMatchObject({ value: "50 m", sub: "70 m already claimed" });
    // 50 m x 312 + 5% tax: the money is for what is still unclaimed, not the whole 120 m.
    expect(i.body).toContain("₹16,380");
    expect(i.body).not.toContain("₹39,312");
  });

  it("a partial claim still offers the credit note link and the accept action", () => {
    const i = short(build({ returns: [note({ qty: 70 })] }))!;
    expect(i.actions.map((a) => a.run ?? a.href)).toEqual(["/buying/returns/new?po=po1&kind=short", "accept-short", "/buying/receipts/new?po=po1"]);
  });

  it("over-claimed data (more claimed than was short) removes the item and never shows a negative quantity", () => {
    expect(short(build({ returns: [note({ qty: 500 })] }))).toBeUndefined();
    expect(short(build({ returns: [note({ qty: 100 }), note({ id: "n2", type: "debit-note", qty: 100 })] }))).toBeUndefined();
  });

  it("acknowledged and settled notes still count as claims (the domain counts every note)", () => {
    expect(short(build({ returns: [note({ status: "acknowledged" })] }))).toBeUndefined();
    expect(short(build({ returns: [note({ status: "settled" })] }))).toBeUndefined();
  });

  it("fractional claims that add up exactly to a fractional shortfall remove the item (no float drift)", () => {
    const p = po({ lines: [line({ qty: 10.3, receivedQty: 10 })] });
    expect(short(build({ pos: [p], returns: [note({ qty: 0.1 }), note({ id: "n2", type: "debit-note", qty: 0.2 })] }))).toBeUndefined();
  });

  it("a goods return for the whole shortfall does not count", () => {
    const i = short(build({ returns: [note({ type: "goods-return", number: "GRT-000001", qty: 120 })] }))!;
    expect(shortBy(i)).toMatchObject({ value: "120 m", sub: "₹37,440" });
  });

  it("a goods return alongside a partial claim does not add to it", () => {
    const i = short(build({ returns: [note({ qty: 70 }), note({ id: "g", type: "goods-return", qty: 50 })] }))!;
    expect(shortBy(i)).toMatchObject({ value: "50 m", sub: "70 m already claimed" });
  });

  it("a note on another order, even for a line with the same id, does not count", () => {
    const i = short(build({ returns: [note({ poId: "po2", qty: 120 }), note({ id: "n2", poId: "po2", type: "debit-note", qty: 120 })] }))!;
    expect(shortBy(i)!.value).toBe("120 m");
  });

  it("a note on this order without an order line does not count", () => {
    const i = short(build({ returns: [note({ claims: [[undefined, 120]] })] }))!;
    expect(shortBy(i)!.value).toBe("120 m");
  });

  it("each order's claims only clear that order", () => {
    const items = build({ pos: [po(), po({ id: "po2", number: "PO-IN-000213" })], returns: [note({ poId: "po2", qty: 120 })] });
    expect(ofKind(items, "short-delivery").map((i) => i.recordId)).toEqual(["po1"]);
  });
});

describe("short on arrival: a multi-line order", () => {
  const two = () => po({ lines: [line({ id: "l1", materialId: "m1" }), line({ id: "l2", materialId: "m2", qty: 500, receivedQty: 400, rate: 100 })] });

  it("with nothing claimed, says two lines are short", () => {
    const i = short(build({ pos: [two()] }))!;
    expect(i.title).toBe("Shree Textiles delivered 2 lines short");
    expect(i.facts).toEqual([]);
  });

  it("one line fully claimed leaves only the other, named and with its own shortfall", () => {
    const i = short(build({ pos: [two()], returns: [note({ lineId: "l1", qty: 120 })] }))!;
    expect(i.title).toBe("The Rib collar from Shree Textiles arrived 100 m short");
    expect(i.facts.map((f) => f.value)).toEqual(["500 m", "400 m", "100 m"]);
    // Nothing is claimed on the line still shown, so it shows money, not "already claimed".
    expect(shortBy(i)!.sub).not.toMatch(/already claimed/);
  });

  it("one line over-claimed does not spill onto the other line", () => {
    const i = short(build({ pos: [two()], returns: [note({ lineId: "l1", qty: 900 })] }))!;
    expect(shortBy(i)!.value).toBe("100 m");
  });

  it("one line partly claimed keeps both lines and counts only the unclaimed value", () => {
    const i = short(build({ pos: [two()], returns: [note({ lineId: "l1", qty: 70 })] }))!;
    expect(i.title).toBe("Shree Textiles delivered 2 lines short");
    // (50 x 312 + 100 x 100) x 1.05 = 26,880
    expect(i.body).toContain("₹26,880");
  });

  it("one line fully claimed and the other partly claimed shows the second with its claimed part", () => {
    const i = short(build({ pos: [two()], returns: [note({ claims: [["l1", 120], ["l2", 40]] })] }))!;
    expect(i.title).toBe("The Rib collar from Shree Textiles arrived 60 m short");
    expect(shortBy(i)).toMatchObject({ value: "60 m", sub: "40 m already claimed" });
  });

  it("both lines claimed in one note removes the item", () => {
    expect(short(build({ pos: [two()], returns: [note({ claims: [["l1", 120], ["l2", 100]] })] }))).toBeUndefined();
  });

  it("a line not yet received is not a short line, and a claim on it changes nothing", () => {
    const p = po({ lines: [line({ id: "l1" }), line({ id: "l2", materialId: "m2", receivedQty: 0 })] });
    const i = short(build({ pos: [p], returns: [note({ lineId: "l2", qty: 1200 })] }))!;
    expect(i.title).toBe("The Core jersey from Shree Textiles arrived 120 m short");
  });

  it("claiming the short line does not hide another line of the same order that is late", () => {
    const p = po({ lines: [line({ id: "l1" }), line({ id: "l2", materialId: "m2", receivedQty: 0, dueDate: "2026-12-01" })] });
    const items = build({ pos: [p], returns: [note({ lineId: "l1", qty: 120 })] });
    expect(short(items)).toBeUndefined();
    expect(items.some((i) => i.recordId === "po1")).toBe(true);
  });
});

/* ---------- AC 2: invoices in status difference ---------- */

describe("invoice differences: who, when and how urgent", () => {
  const inv = (over: Partial<SupplierInvoice> = {}, d: Partial<AttentionData> = {}, who: Person = farah, today = TODAY) =>
    ofKind(build({ invoices: [invoice(over)], ...d }, who, today), "invoice-difference");

  it("only status difference becomes an item", () => {
    for (const status of INVOICE_STATUSES) expect(inv({ status }), status).toHaveLength(status === "difference" ? 1 : 0);
  });

  it("no invoices, or an empty list, gives no invoice items", () => {
    expect(ofKind(build({ invoices: undefined }, farah), "invoice-difference")).toEqual([]);
    expect(ofKind(build({ invoices: [] }, farah), "invoice-difference")).toEqual([]);
  });

  it("is owned by the finance user, and finance sees it in their own list", () => {
    const all = build({ invoices: [invoice()] }, farah);
    const [i] = ofKind(all, "invoice-difference");
    expect(i.ownerId).toBe(farah.id);
    expect(itemsFor(all, farah).map((x) => x.id)).toContain("invoice-i1");
  });

  it("the first finance user owns it when there are two", () => {
    const farah2: Person = { id: "u-fa2", name: "Second finance", role: "finance" };
    expect(inv({}, { users: [founder, farah, farah2] })[0].ownerId).toBe(farah.id);
  });

  it("falls back to the founder when there is no finance user", () => {
    expect(inv({}, { users: [founder, aditi, meera] }, aditi)[0].ownerId).toBe(founder.id);
  });

  it("is due on the invoice's due date", () => {
    expect(inv()[0]).toMatchObject({ dueAt: "2026-12-30", deadline: "Due 30 Dec" });
  });

  it("with no due date (empty or missing) is due three days after the invoice date", () => {
    expect(inv({ dueDate: "" })[0].dueAt).toBe("2026-12-07");
    expect(inv({ dueDate: undefined })[0].dueAt).toBe("2026-12-07");
  });

  it("with no due date, invoice date + 3 crosses a year boundary", () => {
    expect(inv({ dueDate: "", invoiceDate: "2026-12-30" })[0].dueAt).toBe("2027-01-02");
  });

  it("due yesterday is critical; due today is not yet (boundary)", () => {
    expect(inv({ dueDate: "2026-12-09" })[0]).toMatchObject({ severity: "critical", deadline: "Overdue since 9 Dec" });
    expect(inv({ dueDate: TODAY })[0].severity).not.toBe("critical");
    expect(inv({ dueDate: "2026-12-11" })[0].severity).not.toBe("critical");
  });

  it("with no due date: invoice date + 3 = yesterday is critical, = today is not", () => {
    expect(inv({ dueDate: "", invoiceDate: "2026-12-06" })[0].severity).toBe("critical");
    expect(inv({ dueDate: "", invoiceDate: "2026-12-07" })[0].severity).not.toBe("critical");
  });

  it("an invoice whose order is not loaded still becomes an item and does not crash", () => {
    const [i] = inv({ poId: "po-gone" }, { pos: [] });
    expect(i).toMatchObject({ id: "invoice-i1", recordHref: "/buying/invoices/view?id=i1" });
    expect(i.body).not.toMatch(/undefined|NaN/);
  });

  it("several difference invoices each become their own item", () => {
    const items = ofKind(build({ invoices: [invoice(), invoice({ id: "i2", number: "INV-000002" })] }, farah), "invoice-difference");
    expect(items.map((i) => i.id).sort()).toEqual(["invoice-i1", "invoice-i2"]);
  });
});

describe("invoice differences: actions", () => {
  const actionsFor = (u: Person) => ofKind(build({ invoices: [invoice()] }, u), "invoice-difference")[0].actions;

  it("users who can raise notes get the credit note link with &invoice=, then Open the invoice", () => {
    for (const u of users.filter((x) => canRaiseReturn(x))) {
      expect(actionsFor(u).map((a) => [a.label, a.href, a.variant]), u.role).toEqual([
        ["Ask for a credit note", "/buying/returns/new?po=po1&kind=short&invoice=ST-2291", "primary"],
        ["Open the invoice", "/buying/invoices/view?id=i1", "outline"],
      ]);
    }
  });

  it("users who cannot raise notes only get Open the invoice, as the primary", () => {
    const cannot = users.filter((x) => !canRaiseReturn(x));
    expect(cannot.length).toBeGreaterThan(0);
    for (const u of cannot) expect(actionsFor(u).map((a) => [a.label, a.variant]), u.role).toEqual([["Open the invoice", "primary"]]);
  });

  it("the credit note link uses the invoice's own order and the supplier's invoice number, not the internal id", () => {
    const [i] = ofKind(build({ invoices: [invoice({ id: "inv-9", poId: "po-7", supplierRef: "ST-9001" })] }, farah), "invoice-difference");
    expect(i.actions[0].href).toBe("/buying/returns/new?po=po-7&kind=short&invoice=ST-9001");
    expect(i.actions[0].href).not.toContain("inv-9");
  });

  it("a supplier invoice number with a space, '/', '&' or '#' is URL-encoded and round-trips", () => {
    for (const ref of ["ST 2291", "ST/2291/26", "A&B #7"]) {
      const [i] = ofKind(build({ invoices: [invoice({ supplierRef: ref })] }, farah), "invoice-difference");
      const href = i.actions[0].href!;
      expect(href).toBe(`/buying/returns/new?po=po1&kind=short&invoice=${encodeURIComponent(ref)}`);
      expect(href).not.toContain(ref);
      const params = new URLSearchParams(href.split("?")[1]);
      expect(params.get("invoice")).toBe(ref);
      expect(params.get("po")).toBe("po1");
      expect(params.get("kind")).toBe("short");
    }
  });

  it("no invoice action is a run action", () => {
    for (const u of users) expect(actionsFor(u).every((a) => !a.run)).toBe(true);
  });
});

/* ---------- AC 3: notes nobody has acknowledged ---------- */

describe("unacknowledged notes: seven days and the raiser", () => {
  const items = (returns: ReturnNote[], d: Partial<AttentionData> = {}, today = TODAY) => ofKind(build({ pos: [], returns, ...d }, founder, today), "return-unacknowledged");

  it("raised 7 days ago is not an item; 8 days ago is (boundary)", () => {
    expect(items([note({ raisedOn: "2026-12-03" })])).toEqual([]);
    expect(items([note({ raisedOn: "2026-12-02" })])).toHaveLength(1);
  });

  it("is an info item, due a week after it was raised, linking to the note", () => {
    const [i] = items([note({ raisedOn: "2026-12-02" })]);
    expect(i).toMatchObject({ id: "return-n1", severity: "info", dueAt: "2026-12-09", recordHref: "/buying/returns/view?id=n1", recordId: "n1" });
    expect(i.actions.map((a) => [a.label, a.href, a.variant])).toEqual([["Open the note", "/buying/returns/view?id=n1", "primary"]]);
  });

  it("raised today or in the future is not an item", () => {
    expect(items([note({ raisedOn: TODAY }), note({ id: "n2", raisedOn: "2026-12-20" })])).toEqual([]);
  });

  it("acknowledged or settled notes, however old, are not items", () => {
    expect(items([note({ raisedOn: "2026-01-01", status: "acknowledged" }), note({ id: "n2", raisedOn: "2026-01-01", status: "settled" })])).toEqual([]);
  });

  it("every type of note counts: debit note, credit note request and goods return", () => {
    const old = (id: string, type: ReturnNote["type"]) => note({ id, type, raisedOn: "2026-11-01" });
    expect(items([old("a", "debit-note"), old("b", "credit-note-request"), old("c", "goods-return")]).map((i) => i.recordId).sort()).toEqual(["a", "b", "c"]);
  });

  it("8 days across a month boundary is an item; 7 is not", () => {
    expect(items([note({ raisedOn: "2026-11-30" })], {}, "2026-12-08")).toHaveLength(1);
    expect(items([note({ raisedOn: "2026-11-30" })], {}, "2026-12-07")).toEqual([]);
  });

  it("is owned by whoever raised it, by name, even when that is not sourcing", () => {
    const [i] = items([note({ raisedOn: "2026-11-01", history: [{ at: "2026-11-01T10:00:00.000Z", by: "Farah Khan", text: "raised" }] })]);
    expect(i.ownerId).toBe(farah.id);
    const mine = buildAttention(data({ pos: [], returns: [note({ raisedOn: "2026-11-01", history: [{ at: "t", by: "Farah Khan", text: "raised" }] })] }), farah, TODAY);
    expect(itemsFor(mine, farah).map((x) => x.id)).toContain("return-n1");
  });

  it("the raiser is the first history entry, not whoever acted last", () => {
    const history = [
      { at: "2026-11-01T10:00:00.000Z", by: "Rajesh Patil", text: "raised" },
      { at: "2026-11-02T10:00:00.000Z", by: "Aditi Rao", text: "edited" },
    ];
    expect(items([note({ raisedOn: "2026-11-01", history })])[0].ownerId).toBe(rajesh.id);
  });

  it("an unknown raiser falls back to the first sourcing user", () => {
    const [i] = items([note({ raisedOn: "2026-11-01", history: [{ at: "t", by: "Someone who left", text: "raised" }] })]);
    expect(i.ownerId).toBe(aditi.id);
  });

  it("no history at all falls back to sourcing and does not crash", () => {
    const [i] = items([note({ raisedOn: "2026-11-01", history: [] })]);
    expect(i.ownerId).toBe(aditi.id);
  });

  it("a raiser whose name only differs in case is not matched (matching is exact)", () => {
    const [i] = items([note({ raisedOn: "2026-11-01", history: [{ at: "t", by: "farah khan", text: "raised" }] })]);
    expect(i.ownerId).toBe(aditi.id);
  });
});

/* ---------- local midnight ---------- */

describe("the default 'today' at local midnight", () => {
  const at = (y: number, m: number, d: number, h: number, min: number, s = 0) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(y, m, d, h, min, s));
  };

  it("a note raised on 3 Dec becomes an item at 00:00 on 11 Dec, not at 23:59:59 on 10 Dec", () => {
    const d = data({ pos: [], returns: [note({ raisedOn: "2026-12-03" })] });
    at(2026, 11, 10, 23, 59, 59);
    expect(ofKind(buildAttention(d, founder), "return-unacknowledged")).toEqual([]);
    at(2026, 11, 11, 0, 0, 0);
    expect(ofKind(buildAttention(d, founder), "return-unacknowledged")).toHaveLength(1);
  });

  it("an invoice due 10 Dec is not critical at 23:59:59 that day and is critical at 00:00 the next", () => {
    const d = data({ invoices: [invoice({ dueDate: "2026-12-10" })] });
    at(2026, 11, 10, 23, 59, 59);
    expect(ofKind(buildAttention(d, farah), "invoice-difference")[0].severity).not.toBe("critical");
    at(2026, 11, 11, 0, 0, 0);
    expect(ofKind(buildAttention(d, farah), "invoice-difference")[0]).toMatchObject({ severity: "critical", deadline: "Overdue since 10 Dec" });
  });

  it("an invoice with no due date dated 7 Dec turns critical at local midnight into 11 Dec", () => {
    const d = data({ invoices: [invoice({ dueDate: "", invoiceDate: "2026-12-07" })] });
    at(2026, 11, 10, 23, 59, 59);
    expect(ofKind(buildAttention(d, farah), "invoice-difference")[0]).toMatchObject({ dueAt: "2026-12-10", deadline: "Due today" });
    at(2026, 11, 11, 0, 0, 0);
    expect(ofKind(buildAttention(d, farah), "invoice-difference")[0].severity).toBe("critical");
  });
});

/* ---------- across all three ---------- */

describe("the new items alongside the rest", () => {
  it("every new item names a real user as owner and has exactly one primary action for every role", () => {
    const d = data({ returns: [note({ qty: 70, raisedOn: "2026-11-01" })], invoices: [invoice(), invoice({ id: "i2", dueDate: "" })] });
    const ids = new Set(users.map((u) => u.id));
    for (const u of users) {
      for (const i of buildAttention(d, u, TODAY).filter((x) => ["invoice-difference", "return-unacknowledged"].includes(x.kind))) {
        expect(ids.has(i.ownerId), `${u.role} ${i.id}`).toBe(true);
        expect(i.actions.filter((a) => a.variant === "primary"), `${u.role} ${i.id}`).toHaveLength(1);
      }
    }
  });

  it("a note can both be unacknowledged and fully claim a shortfall: the short item goes, the chase item stays", () => {
    const items = build({ returns: [note({ qty: 120, raisedOn: "2026-11-01" })] }, founder);
    expect(short(items)).toBeUndefined();
    expect(ofKind(items, "return-unacknowledged").map((i) => i.recordId)).toEqual(["n1"]);
  });

  it("items stay sorted by deadline with the new kinds mixed in", () => {
    const items = build({ returns: [note({ qty: 70, raisedOn: "2026-11-01" })], invoices: [invoice({ dueDate: "2026-12-05" })] }, founder);
    const due = items.map((i) => i.dueAt);
    expect(due).toEqual([...due].sort());
  });
});
