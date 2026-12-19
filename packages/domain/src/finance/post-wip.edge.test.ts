import { describe, expect, it } from "vitest";

import type { JobberBill } from "../procurement/jobber-bill";
import type { Book } from "./books";
import type { RateRow } from "./money";
import { postJobberBill } from "./post-buying";
import { postWipClearance, postWipWriteOff, wipClearanceDate } from "./post-wip";
import type { CostEvent } from "./valuation";

// E19.2 edges from epic e19 §2.2 R5-R7, §2.3 R16 and §6 E19.2 AC 1, 2, 5. Amounts are minor units.
const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [{ from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 }];
const env = { rates, books };

const line = (orderId: string, qty: number, rate: number) => ({ orderId, orderNumber: orderId.toUpperCase(), jobId: "j", challan: "JWC-1", stage: "Embroidery", qty, rate });
const bill = (over: Partial<JobberBill> = {}): JobberBill =>
  ({ id: "jb-e", number: "JB-000009", supplierId: "s", companyId: "co-in", supplierRef: "x", billDate: "2026-12-15", taxPct: 5, lines: [line("prd-5", 690, 6)], status: "approved", history: [], createdAt: "", updatedAt: "", ...over }) as JobberBill;
const closedOn = (at: string, id = "prd-5") => ({ id, number: id.toUpperCase(), closeOut: { rows: [], closedBy: "x", closedAt: at } });
const offOn = (at: string, id = "prd-5") => ({ id, number: id.toUpperCase(), writeOff: { reason: "r", toLocationId: "l", back: [], written: [], by: "x", at } });
const lines = (r: ReturnType<typeof postWipClearance>) => ("drafts" in r ? r.drafts.flatMap((d) => d.lines.map((l) => [l.account, l.debit, l.credit])) : r);
const debitOf = (r: ReturnType<typeof postWipClearance>) => ("drafts" in r ? (r.drafts[0]?.lines[0]?.debit ?? 0) : Number.NaN);

describe("R5 date: the later of the bill date and the close day", () => {
  it("closed after the bill: the close day", () => {
    expect(wipClearanceDate({ billDate: "2026-12-15" }, closedOn("2026-12-18T06:00:00.000Z"))).toBe("2026-12-18");
  });
  it("bill after the close: the bill date", () => {
    expect(wipClearanceDate({ billDate: "2026-12-20" }, closedOn("2026-12-18T06:00:00.000Z"))).toBe("2026-12-20");
  });
  it("same day: that day", () => {
    expect(wipClearanceDate({ billDate: "2026-12-18" }, closedOn("2026-12-18T06:00:00.000Z"))).toBe("2026-12-18");
  });
  it("a write-off uses writeOff.at, both ways round", () => {
    expect(wipClearanceDate({ billDate: "2026-12-15" }, offOn("2026-12-19T06:00:00.000Z"))).toBe("2026-12-19");
    expect(wipClearanceDate({ billDate: "2026-12-21" }, offOn("2026-12-19T06:00:00.000Z"))).toBe("2026-12-21");
  });
  it("the draft carries the R5 date and key", () => {
    const r = postWipClearance({ ...env, bill: bill({ billDate: "2026-12-20" }), order: closedOn("2026-12-18T06:00:00.000Z") });
    expect("drafts" in r && r.drafts[0]).toMatchObject({ date: "2026-12-20", companyId: "co-in", source: { type: "wip-clearance", id: "prd-5:jb-e", key: "wip-clearance:prd-5:jb-e" } });
  });
});

describe("R6 amount", () => {
  it("INR book: each order's share is its own line total", () => {
    const b = bill({ lines: [line("prd-5", 690, 6), line("prd-6", 33, 3.33), line("prd-5", 10, 1.11)] });
    expect(debitOf(postWipClearance({ ...env, bill: b, order: closedOn("2026-12-18T06:00:00.000Z") }))).toBe(414000 + 1110);
    expect(debitOf(postWipClearance({ ...env, bill: b, order: closedOn("2026-12-18T06:00:00.000Z", "prd-6") }))).toBe(10989);
  });
  it("SG book, odd paise: the shares over three orders add up exactly to the jobber bill's own 1330 debit", () => {
    const b = bill({ companyId: "co-sg", lines: [line("prd-5", 1, 3.33), line("prd-6", 7, 1.07), line("prd-7", 3, 0.99), line("prd-5", 1, 0.01)] });
    const jb = postJobberBill({ ...env, bill: b });
    expect("drafts" in jb).toBe(true);
    const billDebit = ("drafts" in jb ? jb.drafts : []).flatMap((d) => d.lines).filter((l) => l.account === "1330").reduce((s, l) => s + l.debit, 0);
    expect(billDebit).toBeGreaterThan(0);
    const shares = ["prd-5", "prd-6", "prd-7"].map((id) => debitOf(postWipClearance({ ...env, bill: b, order: closedOn("2026-12-18T06:00:00.000Z", id) })));
    expect(shares.every((s) => Number.isInteger(s) && s >= 0)).toBe(true);
    expect(shares.reduce((s, n) => s + n, 0)).toBe(billDebit);
  });
});

describe("R7 accounts by how the order closed", () => {
  it("close-out co-in debits 1300, close-out co-sg debits 1320, both credit 1330", () => {
    expect(lines(postWipClearance({ ...env, bill: bill(), order: closedOn("2026-12-18T06:00:00.000Z") }))).toEqual([["1300", 414000, 0], ["1330", 0, 414000]]);
    expect(lines(postWipClearance({ ...env, bill: bill({ companyId: "co-sg" }), order: closedOn("2026-12-18T06:00:00.000Z") }))).toEqual([["1320", 6624, 0], ["1330", 0, 6624]]);
  });
  it("a write-off debits 5300 in either book", () => {
    expect(lines(postWipClearance({ ...env, bill: bill(), order: offOn("2026-12-19T06:00:00.000Z") }))).toEqual([["5300", 414000, 0], ["1330", 0, 414000]]);
    expect(lines(postWipClearance({ ...env, bill: bill({ companyId: "co-sg" }), order: offOn("2026-12-19T06:00:00.000Z") }))).toEqual([["5300", 6624, 0], ["1330", 0, 6624]]);
  });
});

describe("R16 postWipWriteOff", () => {
  const events: CostEvent[] = [{ companyId: "co-in", date: "2026-11-01", kind: "receipt", skuId: "mat-jer", seq: 0, qty: 1080, valueMinor: 33_696_000 }];
  const row = (o: Partial<{ at: string; skuId: string; qty: number; kind: string; refId: string }> = {}) =>
    ({ at: "2026-12-19T06:00:00.000Z", skuId: "mat-jer", qty: -60, ownerId: "co-in", kind: "consumption", refType: "production-order", refId: "prd-5", ...o }) as Parameters<typeof postWipWriteOff>[0][number];
  const order = { id: "prd-5", number: "PRD-000005" };

  it("everything returned (only transfers on the order) gives no write-off draft", () => {
    expect(postWipWriteOff([row({ kind: "transfer-out", qty: -100 }), row({ kind: "transfer-in", qty: 100 })], events, order)).toEqual({ drafts: [] });
  });
  it("no rows at all gives no draft", () => {
    expect(postWipWriteOff([], events, order)).toEqual({ drafts: [] });
  });
  it("a material with no cost refuses with the existing 'No cost for …' sentence", () => {
    const r = postWipWriteOff([row(), row({ skuId: "mat-none", qty: -2 })], events, order);
    expect(r).toEqual({ refusal: "WIP write-off PRD-000005: No cost for mat-none on 2026-12-19" });
  });
  it("rows on two days post one Dr 5300 / Cr 1310 draft on the later day, keyed by order and owner", () => {
    const r = postWipWriteOff([row({ qty: -40, at: "2026-12-18T06:00:00.000Z" }), row({ qty: -20 })], events, order);
    expect("drafts" in r && r.drafts).toHaveLength(1);
    const d = "drafts" in r ? r.drafts[0]! : undefined;
    expect(d).toMatchObject({ companyId: "co-in", date: "2026-12-19", source: { type: "wip-write-off", id: "prd-5", key: "wip-write-off:prd-5:co-in" } });
    expect(d!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["5300", 1_872_000, 0], ["1310", 0, 1_872_000]]);
  });
});
