import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { ReturnNote } from "@enzi/domain/procurement/return-note";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { describe, expect, it } from "vitest";

import { buildAttention, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-10";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const aditi: Person = { id: "u-a", name: "Aditi Rao", role: "sourcing" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const users = [founder, aditi, farah];

const po = (): PurchaseOrder =>
  ({
    id: "po1",
    number: "PO-IN-000212",
    status: "partly-received",
    supplierId: "s1",
    currency: "INR",
    fxRate: 1,
    purpose: "Pace Tee",
    ownerId: aditi.id,
    lines: [{ id: "l1", materialId: "m1", qty: 1200, uom: "m", rate: 312, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 1080, invoicedQty: 1200 }],
  }) as unknown as PurchaseOrder;

const note = (over: Partial<ReturnNote> & { qty?: number } = {}): ReturnNote => {
  const { qty = 120, ...rest } = over;
  return {
    id: "n1",
    number: "CNR-000001",
    type: "credit-note-request",
    supplierId: "s1",
    poId: "po1",
    status: "raised",
    raisedOn: "2026-12-09",
    history: [{ at: "2026-12-09T10:00:00Z", by: "Aditi Rao", text: "x" }],
    lines: [{ poLineId: "l1", description: "Jersey", qty, uom: "m", rate: 312, taxPct: 5 }],
    ...rest,
  } as unknown as ReturnNote;
};

const invoice = (over: Partial<SupplierInvoice> = {}): SupplierInvoice =>
  ({ id: "i1", number: "INV-000001", supplierRef: "ST-2291", poId: "po1", supplierId: "s1", invoiceDate: "2026-12-04", dueDate: "2026-12-30", status: "difference", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 1200, rate: 312 }], history: [], ...over }) as unknown as SupplierInvoice;

const data = (over: Partial<AttentionData> = {}): AttentionData => ({
  pos: [po()],
  rfqs: [],
  samples: [],
  requisitions: [],
  contractItems: [],
  users,
  supplierName: () => "Shree Textiles",
  materialName: () => "Core jersey",
  ...over,
});

const build = (over: Partial<AttentionData>, who: Person = aditi) => buildAttention(data(over), who, TODAY);
const short = (items: ReturnType<typeof build>) => items.find((i) => i.id === "po-po1-short");

describe("short deliveries and claims", () => {
  it("stays when nothing is claimed, and its credit note action opens the returns form", () => {
    const i = short(build({}))!;
    expect(i.actions[0]).toMatchObject({ label: "Ask Shree Textiles for a credit note", href: "/buying/returns/new?po=po1&kind=short" });
    expect(i.actions[0].run).toBeUndefined();
  });

  it("disappears once debit notes and credit note requests claim the whole shortfall", () => {
    expect(short(build({ returns: [note({ qty: 120 })] }))).toBeUndefined();
    expect(short(build({ returns: [note({ qty: 70 }), note({ id: "n2", type: "debit-note", qty: 50 })] }))).toBeUndefined();
  });

  it("stays with the remaining figure when only partly claimed", () => {
    const i = short(build({ returns: [note({ qty: 70 })] }))!;
    expect(i.title).toBe("The Core jersey from Shree Textiles arrived 50 m short");
    const fact = i.facts.find((f) => f.label === "Short by")!;
    expect(fact).toMatchObject({ value: "50 m", sub: "70 m already claimed" });
  });

  it("a goods return or another order's note does not count as a claim on the shortfall", () => {
    expect(short(build({ returns: [note({ type: "goods-return", qty: 120 }), note({ id: "n3", poId: "other", qty: 120 })] }))).toBeDefined();
  });
});

describe("invoice differences", () => {
  it("become items for the finance user, due on the invoice due date, with a credit note link", () => {
    const [i] = build({ invoices: [invoice(), invoice({ id: "i2", status: "approved" })] }, farah).filter((x) => x.kind === "invoice-difference");
    expect(i).toMatchObject({ id: "invoice-i1", ownerId: farah.id, dueAt: "2026-12-30", recordHref: "/buying/invoices/view?id=i1", pill: "Invoice difference" });
    expect(i.actions.map((a) => [a.label, a.href])).toEqual([
      ["Ask for a credit note", "/buying/returns/new?po=po1&kind=short&invoice=ST-2291"],
      ["Open the invoice", "/buying/invoices/view?id=i1"],
    ]);
  });

  it("go to the founder when there is no finance user, and use the invoice date plus three days without a due date", () => {
    const items = build({ users: [founder, aditi], invoices: [invoice({ dueDate: "" })] }).filter((x) => x.kind === "invoice-difference");
    expect(items[0]).toMatchObject({ ownerId: founder.id, dueAt: "2026-12-07" });
  });

  it("an overdue one is critical; matched, on-hold and draft invoices are not items", () => {
    const [i] = build({ invoices: [invoice({ dueDate: "2026-12-01" })] }).filter((x) => x.kind === "invoice-difference");
    expect(i.severity).toBe("critical");
    const none = build({ invoices: [invoice({ status: "matched" }), invoice({ id: "i3", status: "on-hold" }), invoice({ id: "i4", status: "draft" })] });
    expect(none.some((x) => x.kind === "invoice-difference")).toBe(false);
  });

  it("someone who cannot raise notes only gets the link to the invoice", () => {
    const qc: Person = { id: "u-q", name: "Meera", role: "qc" };
    const [i] = build({ invoices: [invoice()] }, qc).filter((x) => x.kind === "invoice-difference");
    expect(i.actions.map((a) => a.label)).toEqual(["Open the invoice"]);
  });
});

describe("notes nobody has acknowledged", () => {
  const items = (returns: ReturnNote[], who: Person = aditi) => build({ returns }, who).filter((x) => x.kind === "return-unacknowledged");

  it("raised more than seven days ago: an info item for whoever raised it", () => {
    const [i] = items([note({ raisedOn: "2026-12-02" })]);
    expect(i).toMatchObject({ severity: "info", ownerId: aditi.id, title: "Shree Textiles has not acknowledged CNR-000001 yet", recordHref: "/buying/returns/view?id=n1", dueAt: "2026-12-09" });
  });

  it("exactly seven days, acknowledged or settled notes are left alone", () => {
    expect(items([note({ raisedOn: "2026-12-03" })])).toEqual([]);
    expect(items([note({ raisedOn: "2026-11-01", status: "acknowledged" }), note({ id: "n2", raisedOn: "2026-11-01", status: "settled" })])).toEqual([]);
  });

  it("falls back to sourcing when the raiser is not a known user", () => {
    const [i] = items([note({ raisedOn: "2026-11-20", history: [{ at: "t", by: "Someone who left", text: "x" }] })]);
    expect(i.ownerId).toBe(aditi.id);
  });
});

describe("the real seed", () => {
  it("keeps PO-IN-000212 as a 120 m short item on Aditi's Today, and drops the orders whose shortfall is claimed", async () => {
    const [{ default: pos }, { default: returns }, { default: invoices }, { default: seedUsers }] = await Promise.all([
      import("@/src/data/seed/buying/purchase-orders.json"),
      import("@/src/data/seed/buying/returns.json"),
      import("@/src/data/seed/buying/invoices.json"),
      import("@/src/data/seed/users.json"),
    ]);
    const items = buildAttention(
      {
        pos: pos as unknown as PurchaseOrder[],
        returns: returns as unknown as ReturnNote[],
        invoices: invoices as unknown as SupplierInvoice[],
        rfqs: [],
        samples: [],
        requisitions: [],
        contractItems: [],
        users: seedUsers as Person[],
        supplierName: () => "Shree Textiles Surat",
        materialName: () => "Single jersey 180 gsm in Ember",
      },
      seedUsers.find((u) => u.id === "usr-aditi") as Person,
      "2026-12-10",
    );
    const mine = items.filter((i) => i.ownerId === "usr-aditi");
    const headline = mine.find((i) => i.ref === "PO-IN-000212" && i.kind === "short-delivery")!;
    expect(headline.title).toContain("arrived 120 m short");
    expect(headline.actions[0].label).toBe("Ask Shree Textiles Surat for a credit note");
    expect(mine.some((i) => ["PO-IN-000208", "PO-IN-000210"].includes(i.ref) && i.kind === "short-delivery")).toBe(false);
  });
});
