import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import { orderStatus, type Order } from "@enzi/domain/sales/order";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import creditSeed from "@/src/data/seed/selling/credit-notes.json";
import orderSeed from "@/src/data/seed/selling/orders.json";
import posSeed from "@/src/data/seed/selling/tax-invoices-pos.json";
import webSeed from "@/src/data/seed/selling/tax-invoices-web.json";
import sessionSeed from "@/src/data/seed/selling/till-sessions.json";
import { toCsv } from "@/src/modules/buying/reports/csv";
import {
  addDays,
  CHANNELS,
  creditNoteRegister,
  dailySales,
  dateOf,
  inRange,
  invoiceRegister,
  openDifferences,
  returnsByReason,
  returnsRate,
  salesByChannel,
  seriesOf,
  tillRows,
  unshippedOrders,
  type CreditNote,
  type Invoice,
  type SalesRow,
} from "./aggregate";

// Local dates are Indian dates. Pin the zone so the day boundary is IST on every machine.
const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const SEED = [...webSeed, ...posSeed] as unknown as Invoice[];
const inv = (number: string, date: string, total: number, qty = 1, gstin = "27AAEZD1234A1Z5"): Invoice => ({
  number,
  date,
  supplierGstin: gstin,
  lines: [{ qty }],
  totals: { taxable: Math.round((total / 1.05) * 100) / 100, cgst: 0, sgst: 0, igst: Math.round((total - total / 1.05) * 100) / 100, total },
});
const note = (number: string, date: string, original: string, total: number, qty = 1, gstin = "27AAEZD1234A1Z5"): CreditNote => ({ ...inv(number, date, total, qty, gstin), originalInvoiceNumber: original });
const by = (rows: SalesRow[], key: string) => rows.find((r) => r.channel === key)!;
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
};

describe("local dates (IST)", () => {
  it("the zone is pinned to IST", () => {
    expect(new Date("2026-12-01T00:00:00Z").getTimezoneOffset()).toBe(-330);
  });

  it("a timestamp at 00:30 IST belongs to that local day, not the UTC day before", () => {
    expect(dateOf("2026-12-01T19:00:00.000Z")).toBe("2026-12-02"); // 00:30 IST 2 Dec
    expect(dateOf("2026-12-01T18:29:59.999Z")).toBe("2026-12-01"); // 23:59:59 IST 1 Dec
    expect(dateOf("2026-12-01T18:30:00.000Z")).toBe("2026-12-02"); // 00:00 IST 2 Dec
  });

  it("inRange includes both ends, excludes the day either side, and treats an empty end as open", () => {
    expect(inRange("2026-12-01", "2026-12-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-12-31", "2026-12-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-11-30", "2026-12-01", "2026-12-31")).toBe(false);
    expect(inRange("2027-01-01", "2026-12-01", "2026-12-31")).toBe(false);
    expect(inRange("1999-01-01", "", "2026-12-31")).toBe(true);
    expect(inRange("2999-01-01", "2026-12-01", "")).toBe(true);
    expect(inRange("2026-12-05", "", "")).toBe(true);
  });

  it("a backwards range matches nothing", () => {
    expect(inRange("2026-12-05", "2026-12-10", "2026-12-01")).toBe(false);
    expect(salesByChannel(SEED, [], "2026-12-10", "2026-12-01").every((r) => r.gross === 0)).toBe(true);
    expect(dailySales(SEED, [], "2026-12-10", "2026-12-01")).toEqual([]);
    expect(invoiceRegister(SEED, [], "2026-12-10", "2026-12-01")).toEqual([]);
  });

  it("addDays crosses month and year ends, and a leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-12-11", 0)).toBe("2026-12-11");
    expect(addDays("2026-12-11", -29)).toBe("2026-11-12");
  });
});

describe("channels and series", () => {
  it("has Web, the four stores and Business, in that order", () => {
    expect(CHANNELS.map((c) => c.key)).toEqual(["W", "BD", "KM", "IN", "JH", "B"]);
  });

  it("reads the series from the number; a number without dashes has no series", () => {
    expect(seriesOf("MH-W-2627-000001")).toBe("W");
    expect(seriesOf("DL-KM-2627-00001")).toBe("KM");
    expect(seriesOf("MH-CN-2627-00001")).toBe("CN");
    expect(seriesOf("")).toBe("");
    expect(seriesOf("nonsense")).toBe("");
  });

  it("every channel appears with zero when nothing was sold", () => {
    const rows = salesByChannel([], [], "2026-12-01", "2026-12-31");
    expect(rows.map((r) => r.channel)).toEqual(["W", "BD", "KM", "IN", "JH", "B"]);
    expect(rows.every((r) => r.gross === 0 && r.credit === 0 && r.net === 0 && r.pieces === 0)).toBe(true);
  });

  it("a store credit note (own series CN) goes to the store of the invoice it credits", () => {
    const notes = [note("DL-CN-2627-00001", "2026-12-08", "DL-KM-2627-00007", 3649, 1, "07AAEZD1234A1Z6"), note("TG-CN-2627-00001", "2026-12-08", "TG-JH-2627-00001", 4149, 1, "36AAEZD1234A1Z8")];
    const rows = salesByChannel(SEED, notes, "2026-12-08", "2026-12-08");
    expect(by(rows, "KM")).toMatchObject({ gross: 18395, credit: 3649, net: 14746, pieces: 4 });
    expect(by(rows, "JH")).toMatchObject({ gross: 0, credit: 4149, net: -4149, pieces: -1 });
    expect(by(rows, "W").credit).toBe(0);
    expect(rows.some((r) => r.channel === "CN")).toBe(false);
  });

  it("a business sale and its goods back are Business, with GST, and leave the website and every store as they were (E26.11 AC2)", () => {
    const [from, to] = ["2026-12-01", "2026-12-31"];
    const before = salesByChannel(SEED, [], from, to);
    // section 4 of the B2B epic: 84,000 delivered, 10 of the 100 pieces back for 8,400
    const after = salesByChannel([...SEED, inv("MH-B-2627-000001", "2026-12-19", 84_000, 100)], [note("MH-CN-2627-00001", "2026-12-21", "MH-B-2627-000001", 8_400, 10)], from, to);
    expect(after.filter((r) => r.channel !== "B")).toEqual(before.filter((r) => r.channel !== "B"));
    expect(by(before, "B")).toEqual({ channel: "B", gross: 0, credit: 0, net: 0, pieces: 0 });
    expect(by(after, "B")).toEqual({ channel: "B", gross: 84_000, credit: 8_400, net: 75_600, pieces: 90 });
  });

  it("a credit note in a later period than its invoice reduces the later period, not the invoice's", () => {
    const n = note("MH-CN-2627-00001", "2026-12-10", "MH-W-2627-000001", 3499);
    expect(by(salesByChannel(SEED, [n], "2026-11-24", "2026-11-24"), "W")).toMatchObject({ gross: 12996, credit: 0, net: 12996 });
    expect(by(salesByChannel(SEED, [n], "2026-12-10", "2026-12-10"), "W")).toMatchObject({ gross: 0, credit: 3499, net: -3499, pieces: -1 });
  });

  it("a day with more credited than sold is negative in the daily summary", () => {
    const rows = dailySales(SEED, [note("MH-CN-2627-00001", "2026-12-04", "MH-W-2627-000001", 6998, 2)], "2026-12-04", "2026-12-04");
    expect(rows.find((r) => r.channel === "W")).toEqual({ date: "2026-12-04", channel: "W", gross: 2299, credit: 6998, net: -4699, pieces: -1 });
  });

  it("paisa amounts add without floating-point dust", () => {
    const rows = salesByChannel([inv("MH-W-1", "2026-12-01", 0.1), inv("MH-W-2", "2026-12-01", 0.2)], [], "2026-12-01", "2026-12-01");
    expect(by(rows, "W").gross).toBe(0.3);
  });

  it("invoices of an unknown series (not a channel) are left out of the channel figures", () => {
    const rows = salesByChannel([inv("MH-XX-2627-00001", "2026-12-01", 999)], [], "2026-12-01", "2026-12-01");
    expect(rows.every((r) => r.gross === 0)).toBe(true);
    expect(dailySales([inv("MH-XX-2627-00001", "2026-12-01", 999)], [], "2026-12-01", "2026-12-01")).toEqual([]);
  });
});

describe("daily sales", () => {
  it("a single-day range gives only that day", () => {
    const rows = dailySales(SEED, [], "2026-12-03", "2026-12-03");
    expect(rows).toEqual([{ date: "2026-12-03", channel: "KM", gross: 19095, credit: 0, net: 19095, pieces: 5 }]);
  });

  it("an open range (both ends empty) covers every day", () => {
    const rows = dailySales(SEED, [], "", "");
    expect(rows[0].date).toBe("2026-11-24");
    expect(rows.at(-1)!.date).toBe("2026-12-10");
    expect(rows.reduce((s, r) => s + r.pieces, 0)).toBe(SEED.reduce((s, i) => s + i.lines.reduce((t, l) => t + l.qty, 0), 0));
  });

  it("a channel row appears for a day with only credit notes, while channels with nothing stay out", () => {
    const rows = dailySales([], [note("MH-CN-1", "2026-12-12", "KA-IN-2627-00001", 4499)], "2026-12-12", "2026-12-12");
    expect(rows.map((r) => r.channel)).toEqual(["IN"]);
  });
});

describe("registers", () => {
  it("sort by GSTIN, then date, then number", () => {
    const rows = invoiceRegister(SEED, [], "2026-12-01", "2026-12-10");
    const keys = rows.map((r) => `${r.gstin}|${r.date}|${r.number}`);
    expect(keys).toEqual([...keys].sort());
    expect(rows[0].gstin).toBe("07AAEZD1234A1Z6");
    expect(rows.at(-1)!.gstin).toBe("36AAEZD1234A1Z8");
  });

  it("a credit note sits under its own GSTIN with every amount negative", () => {
    const n = note("DL-CN-2627-00001", "2026-12-08", "DL-KM-2627-00008", 3799, 1, "07AAEZD1234A1Z6");
    const rows = invoiceRegister(SEED, [n], "2026-12-08", "2026-12-08");
    const cn = rows.find((r) => r.kind === "Credit note")!;
    expect(cn.gstin).toBe("07AAEZD1234A1Z6");
    expect(cn.total).toBe(-3799);
    expect(cn.taxable).toBeLessThan(0);
    expect(rows.findIndex((r) => r.kind === "Credit note")).toBeLessThan(rows.findIndex((r) => r.gstin === "27AAEZD1234A1Z5"));
  });

  it("credit-note register: range ends included, nothing outside, tax = total - taxable, oldest first", () => {
    const notes = [note("MH-CN-3", "2026-12-31", "MH-W-1", 1050), note("MH-CN-1", "2026-12-01", "MH-W-1", 105), note("MH-CN-2", "2026-11-30", "MH-W-1", 210), note("MH-CN-4", "2027-01-01", "MH-W-1", 210)];
    const rows = creditNoteRegister(notes, "2026-12-01", "2026-12-31");
    expect(rows.map((r) => r.number)).toEqual(["MH-CN-1", "MH-CN-3"]);
    expect(rows[0]).toMatchObject({ taxable: 100, tax: 5, total: 105 });
    expect(creditNoteRegister([], "2026-12-01", "2026-12-31")).toEqual([]);
  });
});

describe("seed sanity at fixed dates", () => {
  const notes = [note("MH-CN-2627-00001", "2026-12-09", "MH-BD-2627-00009", 4499), note("DL-CN-2627-00001", "2026-11-29", "DL-KM-2627-00001", 4499, 1, "07AAEZD1234A1Z6")];

  it("the seeded credit note is the register's only negative row, credited to Web on its own date, and totals still agree", () => {
    const seeded = creditSeed as unknown as CreditNote[];
    expect(seeded).toHaveLength(1);
    const register = invoiceRegister(SEED, seeded, "", "");
    const negative = register.filter((r) => r.total < 0);
    expect(negative).toEqual([{ gstin: "27AAEZD1234A1Z5", kind: "Credit note", number: "MH-CN-2627-00001", date: "2026-12-03", taxable: -2541.53, cgst: -228.73, sgst: -228.74, igst: 0, total: -2999 }]);
    expect(register.filter((r) => r.kind === "Invoice").every((r) => r.total > 0)).toBe(true);
    // Credited to Web (series of MH-W-2627-000001, 24 Nov) on 3 Dec, not on the invoice's date.
    expect(by(salesByChannel(SEED, seeded, "2026-12-03", "2026-12-03"), "W")).toMatchObject({ gross: 0, credit: 2999, net: -2999, pieces: -1 });
    expect(by(salesByChannel(SEED, seeded, "2026-11-24", "2026-11-24"), "W").credit).toBe(0);
    const total = register.reduce((s, r) => s + r.total, 0);
    const daily = dailySales(SEED, seeded, "", "").reduce((s, r) => s + r.net, 0);
    expect(Math.round(daily * 100)).toBe(Math.round(total * 100));
    expect(Math.round(total * 100)).toBe(Math.round((SEED.reduce((s, i) => s + i.totals.total, 0) - 2999) * 100));
  });

  for (const [from, to] of [
    ["2026-11-12", "2026-12-11"],
    ["2026-12-01", "2026-12-01"],
    ["2026-11-29", "2026-12-09"],
    ["2030-01-01", "2030-01-31"],
  ]) {
    it(`daily sales net = tax register total = channel net, ${from}..${to}`, () => {
      const daily = dailySales(SEED, notes, from, to).reduce((s, r) => s + r.net, 0);
      const register = invoiceRegister(SEED, notes, from, to).reduce((s, r) => s + r.total, 0);
      const channels = salesByChannel(SEED, notes, from, to).reduce((s, r) => s + r.net, 0);
      expect(Math.round(daily * 100)).toBe(Math.round(register * 100));
      expect(Math.round(channels * 100)).toBe(Math.round(register * 100));
    });
  }

  it("the seeded 30 days ending 2026-12-11 total every seeded invoice", () => {
    const all = SEED.reduce((s, i) => s + i.totals.total, 0);
    expect(salesByChannel(SEED, [], "2026-11-12", "2026-12-11").reduce((s, r) => s + r.gross, 0)).toBe(all);
  });

  it("the credit-note register total equals the credit column of the daily summary", () => {
    const cn = creditNoteRegister(notes, "2026-11-01", "2026-12-31").reduce((s, r) => s + r.total, 0);
    const daily = dailySales(SEED, notes, "2026-11-01", "2026-12-31").reduce((s, r) => s + r.credit, 0);
    expect(cn).toBe(daily);
  });
});

const line = (o: object = {}) => ({ skuId: "s1", qty: 2, unitPrice: 500, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...o });
const order = (id: string, paidAt: string, lines = [line()], pay: object = {}) => ({ id, number: id.toUpperCase(), lines, payment: { paidAt, amount: 900, storeCredit: 100, points: 0, ...pay } }) as unknown as Order;
const realStatus = (o: Order) => orderStatus(o, []);

describe("orders not shipped", () => {
  it("leaves out a fully cancelled order", () => {
    const rows = unshippedOrders([order("x", "2026-12-01T10:00:00Z", [line({ cancelledQty: 2 })])], realStatus, "2026-12-11", "", "");
    expect(rows).toEqual([]);
  });

  it("a partly cancelled order counts only its live pieces as waiting or reserved", () => {
    const rows = unshippedOrders([order("x", "2026-12-01T10:00:00Z", [line({ qty: 3, cancelledQty: 1, reservedQty: 1 }), line({ skuId: "s2", cancelledQty: 2 })])], realStatus, "2026-12-11", "", "");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ waiting: 1, reserved: 1 });
  });

  it("an order with some lines reserved and some waiting is in, with both columns", () => {
    const rows = unshippedOrders([order("x", "2026-12-01T10:00:00Z", [line({ reservedQty: 2 }), line({ skuId: "s2", qty: 3, reservedQty: 1 })])], realStatus, "2026-12-11", "", "");
    expect(rows[0]).toMatchObject({ waiting: 2, reserved: 3 });
  });

  it("records: a partly shipped order is not counted (it has shipped something), same as the orders list chip", () => {
    const o = order("x", "2026-12-01T10:00:00Z", [line({ shippedQty: 1, reservedQty: 1 })]);
    expect(realStatus(o)).toBe("partly-shipped");
    expect(unshippedOrders([o], realStatus, "2026-12-11", "", "")).toEqual([]);
  });

  it("paid = amount + store credit, rounded to paisa", () => {
    const rows = unshippedOrders([order("x", "2026-12-01T10:00:00Z", [line()], { amount: 0.1, storeCredit: 0.2 })], realStatus, "2026-12-11", "", "");
    expect(rows[0].paid).toBe(0.3);
    const credited = unshippedOrders([order("y", "2026-12-01T10:00:00Z", [line()], { amount: 0, storeCredit: 2499 })], realStatus, "2026-12-11", "", "");
    expect(credited[0].paid).toBe(2499);
  });

  it("paid date is the local day: 00:30 IST on the first day is in range, 23:59 IST the day before is not", () => {
    const orders = [order("in", "2026-11-30T19:00:00.000Z"), order("out", "2026-11-30T18:29:00.000Z"), order("last", "2026-12-10T18:29:59.000Z"), order("after", "2026-12-10T18:30:00.000Z")];
    const rows = unshippedOrders(orders, realStatus, "2026-12-11", "2026-12-01", "2026-12-10");
    expect(rows.map((r) => [r.number, r.paidOn]).sort()).toEqual([
      ["IN", "2026-12-01"],
      ["LAST", "2026-12-10"],
    ]);
  });

  it("age is in local days and crosses a month end and a year end", () => {
    const rows = unshippedOrders([order("a", "2026-11-30T19:00:00.000Z"), order("b", "2026-12-31T17:00:00.000Z")], realStatus, "2027-01-02", "", "");
    expect(Object.fromEntries(rows.map((r) => [r.number, r.ageDays]))).toEqual({ A: 32, B: 2 });
  });

  it("an order paid today is age 0, and a future paid date never shows a negative age", () => {
    const rows = unshippedOrders([order("a", "2026-12-11T05:00:00Z"), order("b", "2026-12-20T05:00:00Z")], realStatus, "2026-12-11", "", "");
    expect(rows.map((r) => r.ageDays)).toEqual([0, 0]);
  });

  it("oldest first, ties by order number", () => {
    const rows = unshippedOrders([order("c", "2026-12-05T05:00:00Z"), order("b", "2026-12-01T05:00:00Z"), order("a", "2026-12-05T05:00:00Z")], realStatus, "2026-12-11", "", "");
    expect(rows.map((r) => r.number)).toEqual(["B", "A", "C"]);
  });

  it("the seeded open orders are found with the real status (no shipments for them)", () => {
    const orders = orderSeed as unknown as Order[];
    const rows = unshippedOrders(orders, realStatus, "2026-12-11", "", "");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.ageDays >= 0)).toBe(true);
    // ord-seed-04 is paid at 20:00 UTC on 23 Nov = 01:30 IST on 24 Nov.
    expect(rows.find((r) => r.orderId === "ord-seed-04")?.paidOn).toBe("2026-11-24");
    // ord-seed-08 paid partly with store credit.
    expect(rows.find((r) => r.orderId === "ord-seed-08")?.paid).toBe(2999);
  });
});

const ret = (type: string, createdAt: string, qty: number, status = "refunded", reason = "defect", orderId = "o1", skuId = "s1") =>
  ({ type, status, createdAt, orderId, lines: [{ skuId, qty, reason }] }) as unknown as CustomerReturn & { createdAt: string };
const shp = (shippedAt: string | undefined, qty: number) => ({ shippedAt, lines: [{ qty }] });

describe("returns rate, 30 days", () => {
  const today = "2026-12-11";

  it("window is today and the 29 days before: day 30 back is out, both for returns and shipments", () => {
    const r = returnsRate(
      [ret("web", "2026-11-11T18:30:00.000Z", 1), ret("web", "2026-11-11T18:29:00.000Z", 100), ret("web", "2026-12-11T18:29:00.000Z", 2), ret("web", "2026-12-11T18:30:00.000Z", 100)],
      [shp("2026-11-12", 4), shp("2026-11-11", 100), shp("2026-12-11", 6), shp("2026-12-12", 100)],
      today,
    );
    expect(r).toEqual({ returned: 3, shipped: 10, rate: 0.3 });
  });

  it("zero shipped gives rate 0 with shipped 0 (the tile shows '-')", () => {
    expect(returnsRate([], [], today)).toEqual({ returned: 0, shipped: 0, rate: 0 });
    expect(returnsRate([ret("web", "2026-12-05T05:00:00Z", 3)], [shp(undefined, 5)], today)).toEqual({ returned: 3, shipped: 0, rate: 0 });
  });

  it("declined returns and store returns are left out; RTO counts", () => {
    const r = returnsRate([ret("web", "2026-12-05T05:00:00Z", 1, "declined"), ret("store", "2026-12-05T05:00:00Z", 5), ret("rto", "2026-12-05T05:00:00Z", 2, "received"), ret("web", "2026-12-05T05:00:00Z", 1, "requested")], [shp("2026-12-01", 10)], today);
    expect(r).toEqual({ returned: 3, shipped: 10, rate: 0.3 });
  });

  it("a lost parcel is not a return, before or after its refund, while its pieces still count as shipped", () => {
    const r = returnsRate([ret("lost", "2026-12-05T05:00:00Z", 4, "inspected", "other"), ret("lost", "2026-12-05T05:00:00Z", 4, "refunded", "other"), ret("rto", "2026-12-05T05:00:00Z", 1, "received", "other")], [shp("2026-12-01", 10)], today);
    expect(r).toEqual({ returned: 1, shipped: 10, rate: 0.1 });
  });

  it("records: returns of pieces shipped before the window still count, so the rate can pass 100%", () => {
    const r = returnsRate([ret("web", "2026-12-10T05:00:00Z", 3)], [shp("2026-12-01", 2)], today);
    expect(r).toEqual({ returned: 3, shipped: 2, rate: 1.5 });
  });

  it("a custom window length of 1 is today only", () => {
    expect(returnsRate([ret("web", "2026-12-10T05:00:00Z", 1)], [shp("2026-12-10", 1), shp("2026-12-11", 4)], today, 1)).toEqual({ returned: 0, shipped: 4, rate: 0 });
  });
});

describe("returns by reason", () => {
  it("value is pieces x the order's unit price for that SKU; an unknown price counts 0", () => {
    const price = (o: string, s: string) => (o === "o1" && s === "s1" ? 2499.5 : o === "o2" && s === "s9" ? 1000 : 0);
    const rows = returnsByReason([ret("web", "2026-12-05T05:00:00Z", 2), ret("web", "2026-12-06T05:00:00Z", 1, "refunded", "defect", "o2", "s9"), ret("rto", "2026-12-06T05:00:00Z", 1, "received", "other", "o3", "s3")], price, "2026-12-01", "2026-12-31");
    expect(rows).toEqual([
      { type: "web", reason: "defect", pieces: 3, value: 5999 },
      { type: "rto", reason: "other", pieces: 1, value: 0 },
    ]);
  });

  it("dated by createdAt in local days: 00:30 IST on the first day is in, 23:59 IST the day before is out", () => {
    const rows = returnsByReason([ret("web", "2026-11-30T19:00:00.000Z", 1), ret("web", "2026-11-30T18:29:00.000Z", 10)], () => 1, "2026-12-01", "2026-12-01");
    expect(rows).toEqual([{ type: "web", reason: "defect", pieces: 1, value: 1 }]);
  });

  it("only declined returns gives no rows; store returns are listed (it is a report of all returns)", () => {
    expect(returnsByReason([ret("web", "2026-12-05T05:00:00Z", 2, "declined")], () => 1, "", "")).toEqual([]);
    expect(returnsByReason([ret("store", "2026-12-05T05:00:00Z", 2)], () => 1, "", "")).toEqual([{ type: "store", reason: "defect", pieces: 2, value: 2 }]);
  });

  it("a lost parcel has its own row with its value, after the other types", () => {
    const rows = returnsByReason([ret("lost", "2026-12-05T05:00:00Z", 1, "inspected", "other"), ret("store", "2026-12-05T05:00:00Z", 1), ret("rto", "2026-12-05T05:00:00Z", 1, "received", "other")], () => 2100, "2026-12-05", "2026-12-05");
    expect(rows).toEqual([
      { type: "rto", reason: "other", pieces: 1, value: 2100 },
      { type: "store", reason: "defect", pieces: 1, value: 2100 },
      { type: "lost", reason: "other", pieces: 1, value: 2100 },
    ]);
  });

  it("sorted by type (web, rto, store) then reason order", () => {
    const rows = returnsByReason(
      [ret("store", "2026-12-05T05:00:00Z", 1, "refunded", "too-small"), ret("rto", "2026-12-05T05:00:00Z", 1, "received", "other"), ret("web", "2026-12-05T05:00:00Z", 1, "refunded", "changed-mind"), ret("web", "2026-12-05T05:00:00Z", 1, "refunded", "too-large")],
      () => 1,
      "",
      "",
    );
    expect(rows.map((r) => `${r.type}/${r.reason}`)).toEqual(["web/too-large", "web/changed-mind", "rto/other", "store/too-small"]);
  });
});

describe("till", () => {
  const amounts = (cash: number, card = 0, credit = 0, points = 0, upi = 0) => ({ cash, card, upi, "store-credit": credit, points });
  const ses = (id: string, status: string, expected?: ReturnType<typeof amounts>, counted?: ReturnType<typeof amounts>, openedAt = "2026-12-10T04:30:00.000Z") => ({ id, storeId: "loc-store-bandra", openedAt, status, expected, counted });

  it("open differences: closed only; a difference on any tender counts; sub-paisa noise and offsetting tenders do not hide it", () => {
    const list = [
      ses("cash", "closed", amounts(100), amounts(99)),
      ses("card", "closed", amounts(100, 50), amounts(100, 51)),
      ses("offset", "closed", amounts(100, 50), amounts(101, 49)),
      ses("noise", "closed", amounts(100.001), amounts(100.004)),
      ses("same", "closed", amounts(100, 50), amounts(100, 50)),
      ses("reviewed", "reviewed", amounts(100), amounts(90)),
      ses("open", "open"),
      ses("half", "closed", amounts(100), undefined),
    ];
    expect(openDifferences(list).map((s) => s.id)).toEqual(["cash", "card", "offset"]);
  });

  it("till rows: totals across tenders; empty until closed; dated by local open day", () => {
    const rows = tillRows([ses("a", "closed", amounts(2000, 500, 100, 50), amounts(1990, 500, 100, 50), "2026-11-30T19:00:00.000Z"), ses("b", "open", undefined, undefined, "2026-11-30T18:00:00.000Z")], "2026-12-01", "2026-12-01");
    expect(rows).toEqual([{ sessionId: "a", storeId: "loc-store-bandra", date: "2026-12-01", expected: 2650, counted: 2640, difference: -10, status: "closed" }]);
    expect(tillRows([ses("b", "open")], "", "")[0]).toMatchObject({ expected: "", counted: "", difference: "" });
  });

  it("the seeded open-differences count matches a tillRows scan of closed sessions with a non-zero difference", () => {
    const sessions = sessionSeed as never[];
    const fromRows = tillRows(sessions, "", "").filter((r) => r.status === "closed" && r.difference !== "" && r.difference !== 0).length;
    expect(openDifferences(sessions)).toHaveLength(fromRows);
  });
});

describe("CSV of report rows", () => {
  it("quotes commas and quotes; guards = + - @ text; numbers (negative too) stay plain, without a rupee sign", () => {
    const n = note("MH-CN-2627-00001", "2026-12-02", "MH-W-2627-000007", 3999);
    const rows = invoiceRegister(SEED, [n], "2026-12-02", "2026-12-02").map((r) => [r.gstin, r.kind, r.number, r.date, r.taxable, r.cgst, r.sgst, r.igst, r.total]);
    const csv = toCsv(["GSTIN", "Type", "Number", "Date", "Taxable", "CGST", "SGST", "IGST", "Total"], rows);
    expect(csv).not.toContain("₹");
    expect(csv).toContain("Credit note,MH-CN-2627-00001,2026-12-02,");
    expect(csv).toMatch(/,-3999$/m);
    expect(csv).not.toContain("'-");
    expect(toCsv(["Name"], [["Shah, A"], ['5" heel'], ["=1+1"], ["+91"], ["-x"], ["@me"], ["₹100"]])).toBe('Name\r\n"Shah, A"\r\n"5"" heel"\r\n\'=1+1\r\n\'+91\r\n\'-x\r\n\'@me\r\n₹100');
  });
});

describe("inputs are never mutated", () => {
  it("no aggregate writes to its inputs", () => {
    const invoices = deepFreeze(structuredClone(SEED));
    const notes = deepFreeze([note("MH-CN-1", "2026-12-02", "MH-BD-2627-00004", 4149)]);
    const orders = deepFreeze(structuredClone(orderSeed) as unknown as Order[]);
    const returns = deepFreeze([ret("web", "2026-12-05T05:00:00Z", 2), ret("web", "2026-12-05T05:00:00Z", 1)]);
    const shipments = deepFreeze([shp("2026-12-05", 3)]);
    const sessions = deepFreeze(structuredClone(sessionSeed) as never[]);
    const before = JSON.stringify([invoices, notes, orders, returns, shipments, sessions]);
    expect(() => {
      salesByChannel(invoices, notes, "", "");
      dailySales(invoices, notes, "", "");
      invoiceRegister(invoices, notes, "", "");
      creditNoteRegister(notes, "", "");
      unshippedOrders(orders, realStatus, "2026-12-11", "", "");
      returnsRate(returns, shipments, "2026-12-11");
      returnsByReason(returns, () => 1, "", "");
      openDifferences(sessions);
      tillRows(sessions, "", "");
    }).not.toThrow();
    expect(JSON.stringify([invoices, notes, orders, returns, shipments, sessions])).toBe(before);
  });
});
