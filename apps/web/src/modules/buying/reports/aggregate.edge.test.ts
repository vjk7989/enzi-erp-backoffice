import { describe, expect, it } from "vitest";
import { PO_STATUSES, PurchaseOrderSchema, type PoLine, type PoStatus, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import {
  filterPos,
  inRange,
  invoiceRegister,
  latePos,
  poStatusSummary,
  receiptRegister,
  spendByKind,
  spendBySupplier,
  supplierRows,
  type ReportFilter,
} from "./aggregate";

const line = (o: Partial<PoLine> = {}): PoLine => ({
  id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 10, taxPct: 0, tolerancePct: 5,
  dueDate: "2026-06-30", receivedQty: 0, invoicedQty: 0, ...o,
});
const NO_CHARGES = { freight: 0, insurance: 0, duty: 0, other: 0 };
const po = (o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "p1", createdAt: "", updatedAt: "", number: "PO-IN-000001", status: "confirmed", companyId: "co-in",
  supplierId: "s1", deliverToId: "loc", currency: "INR", fxRate: 1, paymentTerms: "", purpose: "", ownerId: "u1",
  orderDate: "2026-03-10", lines: [line()], charges: NO_CHARGES, notes: "", history: [], ...o,
});
const rc = (o: Partial<Receipt> = {}): Receipt => ({
  id: "r1", createdAt: "", updatedAt: "", number: "GRN-1", status: "posted", poId: "p1", locationId: "loc",
  receivedOn: "2026-05-01", receivedBy: "Rajesh", notes: "", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, qc: "passed" }],
  history: [], ...o,
});
const YEAR: ReportFilter = { from: "2026-01-01", to: "2026-12-31", companyId: "" };
const kindOf = (id: string) => ({ kind: id === "m2" ? "trim" : "fabric" }) as never;

/* ---------------- date range ---------------- */

describe("edge: date range filter (both ends inclusive)", () => {
  it("from > to matches nothing, not even the two end dates", () => {
    expect(inRange("2026-06-01", "2026-06-30", "2026-06-01")).toBe(false);
    expect(inRange("2026-06-30", "2026-06-30", "2026-06-01")).toBe(false);
    expect(filterPos([po({ orderDate: "2026-06-15" })], { ...YEAR, from: "2026-06-30", to: "2026-06-01" })).toEqual([]);
  });

  it("a single-day range keeps that day only", () => {
    const pos = [po({ id: "a", orderDate: "2026-05-04" }), po({ id: "b", orderDate: "2026-05-05" }), po({ id: "c", orderDate: "2026-05-06" })];
    expect(filterPos(pos, { ...YEAR, from: "2026-05-05", to: "2026-05-05" }).map((p) => p.id)).toEqual(["b"]);
  });

  it("Jan 1 and Dec 31 are in; Dec 31 of the previous year and Jan 1 of the next are out", () => {
    const pos = ["2025-12-31", "2026-01-01", "2026-12-31", "2027-01-01"].map((d, i) => po({ id: String(i), orderDate: d }));
    expect(filterPos(pos, YEAR).map((p) => p.orderDate)).toEqual(["2026-01-01", "2026-12-31"]);
  });

  it("a timestamp late on Dec 31 still counts as Dec 31 (the day part is compared)", () => {
    expect(inRange("2026-12-31T23:59:59.999Z", "2026-01-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-01-01T00:00:00Z", "2026-01-01", "2026-12-31")).toBe(true);
  });

  it("an unknown company id matches nothing", () => {
    expect(filterPos([po(), po({ id: "b", companyId: "co-sg" })], { ...YEAR, companyId: "co-xx" })).toEqual([]);
  });
});

/* ---------------- PO status ---------------- */

describe("edge: poStatusSummary", () => {
  it("empty data keeps one zero row per status, in lifecycle order", () => {
    const rows = poStatusSummary([]);
    expect(rows.map((r) => r.status)).toEqual([...PO_STATUSES]);
    expect(rows.every((r) => r.count === 0 && r.valueInr === 0)).toBe(true);
  });

  it("zero rows are kept next to non-zero rows", () => {
    const rows = poStatusSummary([po({ status: "shipped" })]);
    expect(rows).toHaveLength(PO_STATUSES.length);
    expect(rows.filter((r) => r.count > 0).map((r) => r.status)).toEqual(["shipped"]);
  });

  it("a PO with no lines counts once, valued at its charges in rupees", () => {
    const rows = poStatusSummary([po({ lines: [], currency: "USD", fxRate: 80, charges: { ...NO_CHARGES, freight: 10 } })]);
    expect(rows.find((r) => r.status === "confirmed")).toEqual({ status: "confirmed", count: 1, valueInr: 800 });
  });

  it("each PO converts at its own rate, not a shared one", () => {
    const rows = poStatusSummary([
      po({ id: "a", currency: "USD", fxRate: 80 }),
      po({ id: "b", currency: "SGD", fxRate: 60 }),
      po({ id: "c", currency: "INR", fxRate: 1 }),
    ]);
    expect(rows.find((r) => r.status === "confirmed")?.valueInr).toBe(80000 + 60000 + 1000);
  });

  it("a zero fx rate values the order at zero rupees, without NaN", () => {
    const rows = poStatusSummary([po({ fxRate: 0 }), po({ id: "b" })]);
    expect(rows.find((r) => r.status === "confirmed")).toEqual({ status: "confirmed", count: 2, valueInr: 1000 });
  });

  it("a missing or zero fx rate cannot reach the reports: the PO schema rejects it", () => {
    const { fxRate: _omit, ...noRate } = po();
    expect(PurchaseOrderSchema.safeParse(noRate).success).toBe(false);
    expect(PurchaseOrderSchema.safeParse(po({ fxRate: 0 })).success).toBe(false);
  });

  it("cancelled and draft orders still show in their own status rows (they are only excluded from spend)", () => {
    const rows = poStatusSummary([po({ status: "cancelled" }), po({ id: "b", status: "draft" })]);
    expect(rows.find((r) => r.status === "cancelled")).toMatchObject({ count: 1, valueInr: 1000 });
    expect(rows.find((r) => r.status === "draft")).toMatchObject({ count: 1, valueInr: 1000 });
  });
});

/* ---------------- late orders ---------------- */

describe("edge: latePos", () => {
  it("a line due today is not late (0 days is not listed)", () => {
    expect(latePos([po({ lines: [line({ dueDate: "2026-07-10" })] })], "2026-07-10", "")).toEqual([]);
  });

  it("a line due yesterday is one day late", () => {
    expect(latePos([po({ lines: [line({ dueDate: "2026-07-09" })] })], "2026-07-10", "")[0].daysLate).toBe(1);
  });

  it("counts days across a year boundary", () => {
    expect(latePos([po({ lines: [line({ dueDate: "2025-12-30" })] })], "2026-01-02", "")[0].daysLate).toBe(3);
  });

  it("counts Feb 29 in a leap year", () => {
    expect(latePos([po({ lines: [line({ dueDate: "2028-02-28" })] })], "2028-03-01", "")[0].daysLate).toBe(2);
  });

  it("uses the worst open overdue line, ignoring received and not-yet-due lines", () => {
    const rows = latePos(
      [
        po({
          lines: [
            line({ id: "a", dueDate: "2026-01-01", receivedQty: 100 }),
            line({ id: "b", dueDate: "2026-07-01" }),
            line({ id: "c", dueDate: "2026-06-01", receivedQty: 50 }),
            line({ id: "d", dueDate: "2026-08-01" }),
          ],
        }),
      ],
      "2026-07-10",
      "",
    );
    expect(rows.map((r) => r.daysLate)).toEqual([39]);
  });

  it("a PO with no lines is never late", () => {
    expect(latePos([po({ lines: [] })], "2026-07-10", "")).toEqual([]);
  });

  it("only live statuses are late (not draft, received, closed or cancelled)", () => {
    const statuses: PoStatus[] = [...PO_STATUSES];
    const rows = latePos(
      statuses.map((status, i) => po({ id: status, number: `N${i}`, status, lines: [line({ dueDate: "2026-01-01" })] })),
      "2026-07-10",
      "",
    );
    expect(rows.map((r) => r.po.status).sort()).toEqual(["confirmed", "in-production", "materials-issued", "partly-received", "sent", "shipped"]);
  });

  it("ties on days late are broken by order number ascending", () => {
    const rows = latePos(
      [
        po({ id: "c", number: "PO-IN-000003", lines: [line({ dueDate: "2026-07-01" })] }),
        po({ id: "a", number: "PO-IN-000001", lines: [line({ dueDate: "2026-07-01" })] }),
        po({ id: "b", number: "PO-IN-000002", lines: [line({ dueDate: "2026-07-01" })] }),
      ],
      "2026-07-10",
      "",
    );
    expect(rows.map((r) => r.po.number)).toEqual(["PO-IN-000001", "PO-IN-000002", "PO-IN-000003"]);
  });

  it("keeps the supplier and owner on each row", () => {
    const [row] = latePos([po({ supplierId: "sup-9", ownerId: "usr-7", lines: [line({ dueDate: "2026-07-01" })] })], "2026-07-10", "");
    expect(row.po).toMatchObject({ supplierId: "sup-9", ownerId: "usr-7" });
  });

  it("days late is always a positive whole number", () => {
    const rows = latePos(
      ["2025-03-30", "2025-10-26", "2026-03-29", "2026-07-09", "2026-01-01", "2024-02-29"].map((d, i) =>
        po({ id: `p${i}`, number: `N${i}`, lines: [line({ dueDate: d })] }),
      ),
      "2026-07-10",
      "",
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(Number.isInteger(r.daysLate)).toBe(true);
      expect(r.daysLate).toBeGreaterThan(0);
    }
  });
});

/* ---------------- receipts register ---------------- */

describe("edge: receiptRegister", () => {
  const pos = [po(), po({ id: "p2", companyId: "co-sg" })];

  it("empty data gives no rows", () => expect(receiptRegister([], [], YEAR)).toEqual([]));

  it("from > to gives no rows", () => {
    expect(receiptRegister([rc()], pos, { ...YEAR, from: "2026-12-31", to: "2026-01-01" })).toEqual([]);
  });

  it("a single-day range keeps receipts of that day only", () => {
    const rows = receiptRegister(
      [rc({ id: "a", number: "G1", receivedOn: "2026-05-01" }), rc({ id: "b", number: "G2", receivedOn: "2026-05-02" })],
      pos,
      { ...YEAR, from: "2026-05-02", to: "2026-05-02" },
    );
    expect(rows.map((r) => r.receipt.id)).toEqual(["b"]);
  });

  it("filters by received date, not by the order date", () => {
    const rows = receiptRegister([rc({ receivedOn: "2027-01-02" })], [po({ orderDate: "2026-06-01" })], YEAR);
    expect(rows).toEqual([]);
  });

  it("a receipt for an unknown PO is kept with no order when no company is chosen", () => {
    const rows = receiptRegister([rc({ poId: "ghost" })], pos, YEAR);
    expect(rows).toHaveLength(1);
    expect(rows[0].po).toBeUndefined();
  });

  it("a receipt for an unknown PO is dropped once a company is chosen", () => {
    expect(receiptRegister([rc({ poId: "ghost" })], pos, { ...YEAR, companyId: "co-in" })).toEqual([]);
  });

  it("ties on the received date are ordered by receipt number, newest number first", () => {
    const rows = receiptRegister(
      [rc({ id: "a", number: "GRN-1" }), rc({ id: "b", number: "GRN-3" }), rc({ id: "c", number: "GRN-2" })],
      pos,
      YEAR,
    );
    expect(rows.map((r) => r.receipt.number)).toEqual(["GRN-3", "GRN-2", "GRN-1"]);
  });
});

/* ---------------- supplier performance ---------------- */

describe("edge: supplierRows", () => {
  const today = "2026-07-01";

  it("a supplier with no POs gets no row", () => {
    const rows = supplierRows([po({ supplierId: "s1" })], [], today);
    expect(rows.map((r) => r.supplierId)).toEqual(["s1"]);
  });

  it("a supplier with only draft and cancelled POs gets no row", () => {
    expect(supplierRows([po({ status: "draft" }), po({ id: "b", status: "cancelled" })], [], today)).toEqual([]);
  });

  it("a PO with no lines counts as an order with no on-time or short figure and spend from its charges", () => {
    const [row] = supplierRows([po({ lines: [], charges: { ...NO_CHARGES, other: 50 } })], [], today);
    expect(row).toEqual({ supplierId: "s1", orders: 1, onTimePct: null, shortPct: null, spendInr: 50 });
  });

  it("a line received on the due date itself is on time", () => {
    const [row] = supplierRows(
      [po({ lines: [line({ dueDate: "2026-05-01", receivedQty: 100 })] })],
      [rc({ receivedOn: "2026-05-01" })],
      today,
    );
    expect(row).toMatchObject({ onTimePct: 100, shortPct: 0 });
  });

  it("a line received one day after the due date is late", () => {
    const [row] = supplierRows(
      [po({ lines: [line({ dueDate: "2026-04-30", receivedQty: 100 })] })],
      [rc({ receivedOn: "2026-05-01" })],
      today,
    );
    expect(row.onTimePct).toBe(0);
  });

  it("a line due today with nothing received is not yet counted", () => {
    const [row] = supplierRows([po({ lines: [line({ dueDate: today })] })], [], today);
    expect(row).toMatchObject({ onTimePct: null, shortPct: null });
  });

  it("receipts for unknown POs and draft receipts do not move on-time %", () => {
    const [row] = supplierRows(
      [po({ lines: [line({ dueDate: "2026-05-01", receivedQty: 100 })] })],
      [rc({ poId: "ghost", receivedOn: "2026-04-01" }), rc({ id: "r2", status: "draft", receivedOn: "2026-04-01" }), rc({ id: "r3", receivedOn: "2026-06-01" })],
      today,
    );
    expect(row.onTimePct).toBe(0);
  });

  it("spend converts at each PO's own rate and a zero rate adds nothing", () => {
    const [row] = supplierRows([po({ currency: "USD", fxRate: 80 }), po({ id: "b", fxRate: 0 })], [], today);
    expect(row.spendInr).toBe(80000);
    expect(row.orders).toBe(2);
  });

  it("ties on spend are ordered by supplier id", () => {
    const rows = supplierRows([po({ supplierId: "s-b" }), po({ id: "2", supplierId: "s-a" }), po({ id: "3", supplierId: "s-c" })], [], today);
    expect(rows.map((r) => r.supplierId)).toEqual(["s-a", "s-b", "s-c"]);
  });
});

/* ---------------- spend ---------------- */

describe("edge: spend", () => {
  it("every committed status counts; only draft, waiting for approval and cancelled are left out", () => {
    const pos = PO_STATUSES.map((status, i) => po({ id: status, supplierId: `s${i}`, status }));
    expect(spendBySupplier(pos).map((r) => r.key).sort()).toEqual(
      PO_STATUSES.map((s, i) => [s, `s${i}`] as const)
        .filter(([s]) => s !== "draft" && s !== "pending-approval" && s !== "cancelled")
        .map(([, k]) => k)
        .sort(),
    );
    // Eight committed statuses (materials-issued is committed) at ₹1,000 each.
    expect(spendByKind(pos, kindOf)).toEqual([{ key: "fabric", spendInr: 8000 }]);
    expect(spendBySupplier(pos).map((r) => r.key)).toContain(`s${PO_STATUSES.indexOf("materials-issued")}`);
  });

  it("only draft and cancelled orders gives no spend at all", () => {
    const pos = [po({ status: "draft" }), po({ id: "b", status: "cancelled" })];
    expect(spendBySupplier(pos)).toEqual([]);
    expect(spendByKind(pos, kindOf)).toEqual([]);
  });

  it("a PO with no lines adds its charges to the supplier but nothing to any kind", () => {
    const pos = [po({ lines: [], charges: { ...NO_CHARGES, duty: 25 } })];
    expect(spendBySupplier(pos)).toEqual([{ key: "s1", spendInr: 25 }]);
    expect(spendByKind(pos, kindOf)).toEqual([]);
  });

  it("each PO converts at its own rate (same supplier, two currencies)", () => {
    const pos = [po({ currency: "USD", fxRate: 83.5 }), po({ id: "b", currency: "SGD", fxRate: 61.25 })];
    expect(spendBySupplier(pos)).toEqual([{ key: "s1", spendInr: 83500 + 61250 }]);
    expect(spendByKind(pos, kindOf)).toEqual([{ key: "fabric", spendInr: 83500 + 61250 }]);
  });

  it("a zero fx rate gives zero rupees, not NaN", () => {
    expect(spendBySupplier([po({ fxRate: 0 })])).toEqual([{ key: "s1", spendInr: 0 }]);
    expect(spendByKind([po({ fxRate: 0 })], kindOf)).toEqual([{ key: "fabric", spendInr: 0 }]);
  });

  it("ties on spend are ordered by key", () => {
    const pos = [po({ supplierId: "zeta" }), po({ id: "b", supplierId: "alpha" })];
    expect(spendBySupplier(pos).map((r) => r.key)).toEqual(["alpha", "zeta"]);
    const kinds = spendByKind([po({ lines: [line({ id: "x", materialId: "m2" }), line({ id: "y", materialId: "m1" })] })], kindOf);
    expect(kinds.map((r) => r.key)).toEqual(["fabric", "trim"]);
  });

  it("supplier spend and kind spend agree when there are no charges", () => {
    const pos = [
      po({ lines: [line({ taxPct: 12 }), line({ id: "l2", materialId: "m2", qty: 3, rate: 7.33, taxPct: 5 })], currency: "USD", fxRate: 82.4 }),
      po({ id: "b", supplierId: "s2", lines: [line({ qty: 1, rate: 0.01 })] }),
    ];
    const bySupplier = spendBySupplier(pos).reduce((s, r) => s + r.spendInr, 0);
    const byKind = spendByKind(pos, kindOf).reduce((s, r) => s + r.spendInr, 0);
    // Kind spend rounds per line, supplier spend per order, so allow one rupee per line.
    expect(Math.abs(bySupplier - byKind)).toBeLessThanOrEqual(3);
  });
});

/* ---------------- invoice register ---------------- */

describe("edge: invoiceRegister", () => {
  const inv = (o: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
    id: "i1", createdAt: "", updatedAt: "", number: "INV-1", supplierRef: "S-1", poId: "p1", supplierId: "s1",
    invoiceDate: "2026-05-01", dueDate: "2026-06-01", status: "matched",
    lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 10 }], history: [], ...o,
  });
  const billed = (qty: number, rate: number) => [{ poLineId: "l1", materialId: "m1", uom: "m" as const, qty, rate }];
  const inPo = po({ lines: [line({ receivedQty: 100 })] });
  const usdPo = po({ id: "p2", companyId: "co-sg", currency: "USD", fxRate: 83.6, lines: [line({ receivedQty: 100 })] });
  const pos = [inPo, usdPo];

  it("empty invoices or empty orders give no rows / rows with no order", () => {
    expect(invoiceRegister([], pos, YEAR)).toEqual([]);
    expect(invoiceRegister([], [], YEAR)).toEqual([]);
  });

  it("Jan 1 and Dec 31 are in; the days just outside are out", () => {
    const list = ["2025-12-31", "2026-01-01", "2026-12-31", "2027-01-01"].map((d, i) => inv({ id: `i${i}`, number: `INV-${i}`, invoiceDate: d }));
    expect(invoiceRegister(list, pos, YEAR).map((r) => r.invoice.invoiceDate)).toEqual(["2026-12-31", "2026-01-01"]);
  });

  it("a single-day range keeps that day only; from > to keeps nothing", () => {
    const list = [inv({ id: "a", invoiceDate: "2026-05-01" }), inv({ id: "b", number: "INV-2", invoiceDate: "2026-05-02" })];
    expect(invoiceRegister(list, pos, { ...YEAR, from: "2026-05-02", to: "2026-05-02" }).map((r) => r.invoice.id)).toEqual(["b"]);
    expect(invoiceRegister(list, pos, { ...YEAR, from: "2026-05-02", to: "2026-05-01" })).toEqual([]);
  });

  it("filters on the invoice date, not the due date or the order date", () => {
    const r = invoiceRegister([inv({ invoiceDate: "2025-12-20", dueDate: "2026-01-20" })], [po({ orderDate: "2026-02-01", lines: [line({ receivedQty: 100 })] })], YEAR);
    expect(r).toEqual([]);
  });

  it("an invoice whose PO is missing is kept with no order when no company is chosen", () => {
    const [row] = invoiceRegister([inv({ poId: "ghost" })], pos, YEAR);
    expect(row.po).toBeUndefined();
    expect(row.differenceInr).toBe(0);
  });

  it("an invoice whose PO is missing is dropped for either company", () => {
    expect(invoiceRegister([inv({ poId: "ghost" })], pos, { ...YEAR, companyId: "co-in" })).toEqual([]);
    expect(invoiceRegister([inv({ poId: "ghost" })], pos, { ...YEAR, companyId: "co-sg" })).toEqual([]);
  });

  it("the company comes from the invoice's PO", () => {
    const list = [inv({ id: "a" }), inv({ id: "b", number: "INV-2", poId: "p2" })];
    expect(invoiceRegister(list, pos, { ...YEAR, companyId: "co-sg" }).map((r) => r.invoice.id)).toEqual(["b"]);
    expect(invoiceRegister(list, pos, { ...YEAR, companyId: "co-in" }).map((r) => r.invoice.id)).toEqual(["a"]);
  });

  it("multi-currency: billed and difference convert at the PO's own fx rate", () => {
    const rows = invoiceRegister(
      [inv({ id: "a", lines: billed(100, 10) }), inv({ id: "b", number: "INV-2", poId: "p2", lines: billed(100, 11) })],
      pos,
      YEAR,
    );
    const byId = Object.fromEntries(rows.map((r) => [r.invoice.id, r]));
    expect(byId.a).toMatchObject({ billedInr: 1000, differenceInr: 0 });
    expect(byId.b).toMatchObject({ billedInr: Math.round(1100 * 83.6), differenceInr: Math.round(100 * 83.6) });
  });

  it("under-billed rate gives a negative difference", () => {
    const [row] = invoiceRegister([inv({ lines: billed(100, 9) })], pos, YEAR);
    expect(row).toMatchObject({ billedInr: 900, differenceInr: -100 });
  });

  it("under-billed rate on a foreign order is negative in rupees too", () => {
    const [row] = invoiceRegister([inv({ poId: "p2", lines: billed(100, 9.5) })], pos, YEAR);
    expect(row.differenceInr).toBe(Math.round(-50 * 83.6));
  });

  it("billing less quantity than received is not a difference (the rest is billed later)", () => {
    const [row] = invoiceRegister([inv({ lines: billed(40, 10) })], pos, YEAR);
    expect(row).toMatchObject({ billedInr: 400, differenceInr: 0 });
  });

  it("billing more than received is over-billed (positive)", () => {
    const [row] = invoiceRegister([inv({ lines: billed(120, 10) })], pos, YEAR);
    expect(row.differenceInr).toBe(200);
  });

  it("a second invoice for the same received goods is flagged as over-billed, the first is not", () => {
    const rows = invoiceRegister(
      [inv({ id: "a", number: "INV-1", invoiceDate: "2026-05-01" }), inv({ id: "b", number: "INV-2", invoiceDate: "2026-05-02" })],
      pos,
      YEAR,
    );
    const byId = Object.fromEntries(rows.map((r) => [r.invoice.id, r.differenceInr]));
    expect(byId).toEqual({ a: 0, b: 1000 });
  });

  it("an invoice from outside the range still counts as already billed for one inside it", () => {
    const rows = invoiceRegister(
      [inv({ id: "old", number: "INV-0", invoiceDate: "2025-12-15" }), inv({ id: "new", number: "INV-9", invoiceDate: "2026-02-01" })],
      pos,
      YEAR,
    );
    expect(rows.map((r) => [r.invoice.id, r.differenceInr])).toEqual([["new", 1000]]);
  });

  it("newest first, ties on date broken by invoice number descending", () => {
    const rows = invoiceRegister(
      [
        inv({ id: "a", number: "INV-1", invoiceDate: "2026-05-01" }),
        inv({ id: "b", number: "INV-3", invoiceDate: "2026-05-01" }),
        inv({ id: "c", number: "INV-2", invoiceDate: "2026-05-01" }),
        inv({ id: "d", number: "INV-0", invoiceDate: "2026-06-01" }),
      ],
      pos,
      YEAR,
    );
    expect(rows.map((r) => r.invoice.id)).toEqual(["d", "b", "c", "a"]);
  });
});
