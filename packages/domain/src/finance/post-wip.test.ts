import { describe, expect, it } from "vitest";

import type { JobberBill } from "../procurement/jobber-bill";
import type { Book } from "./books";
import type { RateRow } from "./money";
import { postWipClearance, postWipWriteOff, wipClearanceDate } from "./post-wip";
import type { CostEvent } from "./valuation";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [{ from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 }];
const env = { rates, books };

const line = (orderId: string, qty: number, rate: number) => ({ orderId, orderNumber: orderId.toUpperCase(), jobId: "j", challan: "JWC-1", stage: "Embroidery", qty, rate });
const bill = (over: Partial<JobberBill> = {}): JobberBill =>
  ({ id: "jb-1", number: "JB-000001", supplierId: "s", companyId: "co-in", supplierRef: "x", billDate: "2026-12-15", taxPct: 5, lines: [line("prd-5", 690, 6)], status: "approved", history: [], createdAt: "", updatedAt: "", ...over }) as JobberBill;
const closed = { id: "prd-5", number: "PRD-000005", closeOut: { rows: [], closedBy: "x", closedAt: "2026-12-18T10:00:00.000Z" } };
const off = { id: "prd-5", number: "PRD-000005", writeOff: { reason: "r", toLocationId: "l", back: [], written: [], by: "x", at: "2026-12-19T10:00:00.000Z" } };
const amounts = (r: ReturnType<typeof postWipClearance>) => ("drafts" in r ? r.drafts.map((d) => d.lines.map((l) => [l.account, l.debit, l.credit])) : r);

describe("postWipClearance", () => {
  it("close-out in the IN book: Dr 1300 / Cr 1330 4,140.00, dated at the later day", () => {
    const r = postWipClearance({ ...env, bill: bill(), order: closed });
    expect(amounts(r)).toEqual([[["1300", 414000, 0], ["1330", 0, 414000]]]);
    const d = (r as { drafts: { memo: string; date: string; source: { key: string } }[] }).drafts[0]!;
    expect(d).toMatchObject({ memo: "WIP cleared PRD-000005 JB-000001", date: "2026-12-18", source: { key: "wip-clearance:prd-5:jb-1" } });
  });
  it("a write-off debits 5300", () => {
    expect(amounts(postWipClearance({ ...env, bill: bill(), order: off }))).toEqual([[["5300", 414000, 0], ["1330", 0, 414000]]]);
  });
  it("an SG bill debits 1320 in SGD", () => {
    const r = postWipClearance({ ...env, bill: bill({ companyId: "co-sg" }), order: closed });
    expect(amounts(r)).toEqual([[["1320", 6624, 0], ["1330", 0, 6624]]]);
  });
  it("a bill approved after the close is dated on the bill", () => {
    expect(wipClearanceDate({ billDate: "2026-12-20" }, closed)).toBe("2026-12-20");
  });
  it("shares over two orders add up to the bill's 1330 debit; only the asked order is returned", () => {
    const b = bill({ companyId: "co-sg", lines: [line("prd-5", 1, 7), line("prd-6", 1, 7), line("prd-7", 1, 7)] });
    const total = [closed, { ...closed, id: "prd-6" }, { ...closed, id: "prd-7" }].map((o) => {
      const r = postWipClearance({ ...env, bill: b, order: o });
      return "drafts" in r ? r.drafts[0]!.lines[0]!.debit : -1;
    });
    expect(total.reduce((s, n) => s + n, 0)).toBe(Math.round(2100 * 0.016));
  });
  it("an order with no line on the bill clears nothing", () => {
    expect(postWipClearance({ ...env, bill: bill(), order: { ...closed, id: "prd-9" } })).toEqual({ drafts: [] });
  });
  it("an unapproved bill is refused", () => {
    expect(postWipClearance({ ...env, bill: bill({ status: "recorded" }), order: closed })).toEqual({ refusal: "The bill is not approved yet." });
  });
  it("a missing INR→SGD rate gives the existing sentence", () => {
    expect(postWipClearance({ rates: [], books, bill: bill({ companyId: "co-sg" }), order: closed })).toEqual({ refusal: "Add the INR→SGD rate for 2026-12-15" });
  });
});

describe("postWipWriteOff", () => {
  const events: CostEvent[] = [{ companyId: "co-in", date: "2026-11-01", kind: "receipt", skuId: "mat-jer", seq: 0, qty: 1080, valueMinor: 33_696_000 }];
  const row = (qty: number, refId = "prd-5") => ({ at: "2026-12-19T10:00:00.000Z", skuId: "mat-jer", qty, ownerId: "co-in", kind: "consumption" as const, refType: "production-order", refId });
  it("60 kg at 312 posts Dr 5300 / Cr 1310 18,720.00", () => {
    const r = postWipWriteOff([row(-60)], events, off);
    expect("drafts" in r && r.drafts[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["5300", 1_872_000, 0], ["1310", 0, 1_872_000]]);
    expect("drafts" in r && r.drafts[0]!.memo).toBe("WIP write-off PRD-000005");
  });
  it("a material with no cost refuses", () => {
    expect(postWipWriteOff([row(-60)], [], off)).toHaveProperty("refusal");
  });
  it("rows of another order are ignored", () => {
    expect(postWipWriteOff([row(-60, "prd-6")], events, off)).toEqual({ drafts: [] });
  });
});
