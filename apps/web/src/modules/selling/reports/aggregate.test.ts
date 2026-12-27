import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import { describe, expect, it } from "vitest";
import creditSeed from "@/src/data/seed/selling/credit-notes.json";
import posSeed from "@/src/data/seed/selling/tax-invoices-pos.json";
import webSeed from "@/src/data/seed/selling/tax-invoices-web.json";
import sessionSeed from "@/src/data/seed/selling/till-sessions.json";
import { toCsv } from "@/src/modules/buying/reports/csv";
import { addDays, creditNoteRegister, dailySales, inRange, invoiceRegister, openDifferences, returnsByReason, returnsRate, salesByChannel, tillRows, unshippedOrders, type CreditNote, type SalesRow } from "./aggregate";

const invoices = [...webSeed, ...posSeed] as never[];
const NOTE = (over: Partial<CreditNote> = {}): CreditNote => ({
  number: "MH-CN-2627-00001",
  date: "2026-12-02",
  supplierGstin: "27AAEZD1234A1Z5",
  originalInvoiceNumber: "MH-BD-2627-00001",
  lines: [{ qty: 1 }],
  totals: { taxable: 3219.49, cgst: 289.75, sgst: 289.76, igst: 0, total: 3799 },
  ...over,
});
const by = (rows: SalesRow[], key: string) => rows.find((r) => r.channel === key)!;

describe("sales by channel", () => {
  it("sums one seeded day per channel, in rupees including GST", () => {
    const rows = salesByChannel(invoices, [], "2026-12-02", "2026-12-02");
    expect(by(rows, "W")).toMatchObject({ gross: 7798, net: 7798, pieces: 2 });
    expect(by(rows, "BD")).toMatchObject({ gross: 17296, pieces: 4 });
    expect(by(rows, "KM")).toMatchObject({ gross: 0, pieces: 0 });
    expect(rows).toHaveLength(6);
  });

  it("net is invoices minus credit notes, and the credit follows the credited invoice's channel", () => {
    const rows = salesByChannel(invoices, [NOTE()], "2026-12-02", "2026-12-02");
    expect(by(rows, "BD")).toMatchObject({ gross: 17296, credit: 3799, net: 13497, pieces: 3 });
    expect(by(rows, "W").credit).toBe(0);
  });

  it("includes both ends of the range and nothing outside it", () => {
    expect(by(salesByChannel(invoices, [], "2026-12-08", "2026-12-09"), "W").gross).toBe(8597);
    expect(by(salesByChannel(invoices, [], "2026-12-09", "2026-12-09"), "W").gross).toBe(0);
    expect(by(salesByChannel(invoices, [], "2026-12-08", "2026-12-08"), "KM").gross).toBe(18395);
    expect(inRange("2026-12-09", "2026-12-09", "2026-12-09")).toBe(true);
    expect(inRange("2026-12-10", "2026-12-09", "2026-12-09")).toBe(false);
  });

  it("gives zeros, not errors, for an empty range", () => {
    expect(salesByChannel(invoices, [NOTE()], "2030-01-01", "2030-01-31").every((r) => r.gross === 0 && r.net === 0 && r.pieces === 0)).toBe(true);
    expect(dailySales(invoices, [NOTE()], "2030-01-01", "2030-01-31")).toEqual([]);
  });
});

describe("daily sales summary", () => {
  it("lists day by channel, oldest first, only where something happened", () => {
    const rows = dailySales(invoices, [], "2026-12-08", "2026-12-09");
    expect(rows.map((r) => [r.date, r.channel, r.gross, r.pieces])).toEqual([
      ["2026-12-08", "W", 8597, 3],
      ["2026-12-08", "KM", 18395, 5],
      ["2026-12-09", "BD", 26294, 6],
    ]);
  });

  it("shows a day with only a credit note as a negative net", () => {
    const rows = dailySales([], [NOTE()], "2026-12-02", "2026-12-02");
    expect(rows).toEqual([{ date: "2026-12-02", channel: "BD", gross: 0, credit: 3799, net: -3799, pieces: -1 }]);
  });
});

describe("registers", () => {
  it("lists credit notes as negative rows next to the invoices", () => {
    const rows = invoiceRegister(invoices, [NOTE()], "2026-12-02", "2026-12-02");
    expect(rows.filter((r) => r.kind === "Credit note")).toHaveLength(1);
    expect(rows.every((r) => r.date === "2026-12-02")).toBe(true);
    const cn = rows.find((r) => r.kind === "Credit note")!;
    expect(cn).toMatchObject({ taxable: -3219.49, cgst: -289.75, sgst: -289.76, igst: 0, total: -3799 });
    expect(Object.is(cn.igst, -0)).toBe(false);
  });

  it("totals of the register equal net sales", () => {
    const rows = invoiceRegister(invoices, [NOTE()], "2026-11-01", "2026-12-31");
    const sum = rows.reduce((s, r) => s + r.total, 0);
    const net = salesByChannel(invoices, [NOTE()], "2026-11-01", "2026-12-31").reduce((s, r) => s + r.net, 0);
    expect(Math.round(sum * 100)).toBe(Math.round(net * 100));
  });

  it("registers credit notes in range with their tax", () => {
    expect(creditNoteRegister([NOTE(), NOTE({ number: "MH-CN-2627-00002", date: "2026-12-05" })], "2026-12-03", "2026-12-05")).toEqual([
      { number: "MH-CN-2627-00002", date: "2026-12-05", originalInvoiceNumber: "MH-BD-2627-00001", taxable: 3219.49, tax: 579.51, total: 3799 },
    ]);
    expect(creditNoteRegister(creditSeed as never[], "2026-01-01", "2026-12-31")).toEqual([
      { number: "MH-CN-2627-00001", date: "2026-12-03", originalInvoiceNumber: "MH-W-2627-000001", taxable: 2541.53, tax: 457.47, total: 2999 },
    ]);
  });
});

const line = { skuId: "s1", qty: 2, unitPrice: 500, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 };
const order = (id: string, paidAt: string, over: object = {}) =>
  ({ id, number: id.toUpperCase(), lines: [line], payment: { paidAt, amount: 900, storeCredit: 100, points: 0 }, ...over }) as never;

describe("orders not shipped", () => {
  it("keeps unshipped orders paid in range, with age in local days and pieces waiting or reserved", () => {
    const orders = [order("a", "2026-12-01T10:00:00Z", { lines: [{ ...line, reservedQty: 1 }] }), order("b", "2026-12-10T10:00:00Z"), order("c", "2026-12-01T10:00:00Z"), order("d", "2026-12-11T10:00:00Z")];
    const status = (o: { id: string }) => (o.id === "c" ? "shipped" : "reserved");
    const rows = unshippedOrders(orders, status as never, "2026-12-11", "2026-12-01", "2026-12-10");
    expect(rows.map((r) => [r.number, r.paid, r.ageDays, r.waiting, r.reserved])).toEqual([
      ["A", 1000, 10, 1, 1],
      ["B", 1000, 1, 2, 0],
    ]);
  });

  it("is empty when nothing is waiting", () => {
    expect(unshippedOrders([], () => "paid", "2026-12-11", "", "")).toEqual([]);
  });
});

const ret = (type: string, createdAt: string, lines: { qty: number; reason: string }[], status = "refunded") =>
  ({ type, status, createdAt, orderId: "o1", lines: lines.map((l) => ({ skuId: "s1", ...l })) }) as unknown as CustomerReturn & { createdAt: string };

describe("returns", () => {
  it("rate is returned over shipped pieces, web only, for the 30 days ending today", () => {
    const returns = [ret("web", "2026-12-05T10:00:00Z", [{ qty: 2, reason: "defect" }]), ret("rto", "2026-11-20T10:00:00Z", [{ qty: 1, reason: "other" }]), ret("store", "2026-12-05T10:00:00Z", [{ qty: 9, reason: "defect" }]), ret("web", "2026-12-06T10:00:00Z", [{ qty: 7, reason: "defect" }], "declined"), ret("web", "2026-11-10T10:00:00Z", [{ qty: 5, reason: "defect" }])];
    const shipments = [{ shippedAt: "2026-11-12", lines: [{ qty: 10 }] }, { shippedAt: "2026-11-10", lines: [{ qty: 99 }] }, { lines: [{ qty: 99 }] }];
    expect(returnsRate(returns, shipments, "2026-12-10")).toEqual({ returned: 3, shipped: 10, rate: 0.3 });
  });

  it("leaves a lost parcel out of the returns rate", () => {
    expect(returnsRate([ret("lost", "2026-12-05T10:00:00Z", [{ qty: 2, reason: "other" }])], [], "2026-12-10").returned).toBe(0);
  });

  it("is 0 with nothing shipped, never NaN", () => {
    const r = returnsRate([ret("web", "2026-12-05T10:00:00Z", [{ qty: 2, reason: "defect" }])], [], "2026-12-10");
    expect(r).toEqual({ returned: 2, shipped: 0, rate: 0 });
    expect(Number.isNaN(returnsRate([], [], "2026-12-10").rate)).toBe(false);
  });

  it("counts pieces and value per type and reason, leaving out declined returns and dates outside the range", () => {
    const returns = [
      ret("web", "2026-12-05T10:00:00Z", [{ qty: 1, reason: "defect" }, { qty: 2, reason: "too-small" }]),
      ret("web", "2026-12-06T10:00:00Z", [{ qty: 1, reason: "defect" }]),
      ret("store", "2026-12-06T10:00:00Z", [{ qty: 1, reason: "defect" }]),
      ret("web", "2026-12-06T10:00:00Z", [{ qty: 4, reason: "defect" }], "declined"),
      ret("web", "2026-12-07T10:00:00Z", [{ qty: 3, reason: "defect" }]),
    ];
    expect(returnsByReason(returns, () => 250, "2026-12-05", "2026-12-06")).toEqual([
      { type: "web", reason: "too-small", pieces: 2, value: 500 },
      { type: "web", reason: "defect", pieces: 2, value: 500 },
      { type: "store", reason: "defect", pieces: 1, value: 250 },
    ]);
    expect(returnsByReason(returns, () => 250, "2030-01-01", "2030-01-02")).toEqual([]);
  });
});

describe("till sessions", () => {
  const sessions = sessionSeed as never[];
  it("counts only closed sessions with a difference as open", () => {
    expect(openDifferences(sessions).map((s: { id: string }) => s.id)).toEqual(["ses-seed-13"]);
  });

  it("lists sessions opened in range, newest first, with totals and the difference", () => {
    const rows = tillRows(sessions, "2026-12-10", "2026-12-11");
    expect(rows.map((r) => [r.sessionId, r.date, r.status])).toEqual([["ses-seed-14", "2026-12-11", "open"], ["ses-seed-10", "2026-12-10", "reviewed"], ["ses-seed-13", "2026-12-10", "closed"]]);
    expect(rows[0]).toMatchObject({ expected: "", counted: "", difference: "" });
    expect(rows[2]).toMatchObject({ expected: 2000, counted: 1800, difference: -200 });
    expect(tillRows(sessions, "2030-01-01", "2030-01-02")).toEqual([]);
  });
});

describe("dates and csv", () => {
  it("moves dates across month ends", () => {
    expect(addDays("2026-12-01", -6)).toBe("2026-11-25");
    expect(addDays("2026-12-10", -29)).toBe("2026-11-11");
  });

  it("guards formulas and quotes commas and quotes", () => {
    expect(toCsv(["A", "B"], [["=SUM(A1)", 'He said "hi", ok'], ["+1", -5]])).toBe('A,B\r\n\'=SUM(A1),"He said ""hi"", ok"\r\n\'+1,-5');
  });
});
