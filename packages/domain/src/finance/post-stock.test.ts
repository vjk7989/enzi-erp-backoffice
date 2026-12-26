import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import { postCustomsTransfer, transferPrice } from "./intercompany";
import { validateJournal } from "./journal";
import { postCapitalisation, postCogs, quantityEvents, type StockMovement } from "./post-stock";
import { postWipWriteOff } from "./post-wip";
import type { CostEvent } from "./valuation";
import type { Movement } from "../stock/ledger";

const book = (companyId: string, currency: string, status: "placeholder" | "confirmed" = "placeholder"): Book => ({
  companyId, currency, fiscalStartMonth: 4, status: "active", settings: [{ key: "transferMarkupPct", value: 10, status }],
});
const sg = book("co-sg", "SGD");
const inn = book("co-in", "INR");
const ev = (companyId: string, skuId: string, qty: number, valueMinor: number): CostEvent => ({ companyId, skuId, date: "2026-01-01", seq: 1, kind: "receipt", qty, valueMinor });
const mv = (o: Partial<StockMovement>): StockMovement => ({ at: "2026-02-01T10:00:00+05:30", skuId: "sku-a", qty: -2, ownerId: "co-in", kind: "sale", refType: "pos-sale", refId: "S1", ...o });

describe("postCogs", () => {
  const costs = [ev("co-in", "sku-a", 10, 10000)];
  it("posts sales Dr 5000 / Cr 1300 and returns the reverse; ignores seeded rows", () => {
    const r = postCogs([mv({}), mv({ refId: "S0", refType: undefined }), mv({ kind: "sale-return", refType: "customer-return", refId: "R1", qty: 1 })], costs);
    if (!("drafts" in r)) throw new Error(r.refusal);
    expect(r.drafts).toHaveLength(2);
    expect(r.drafts[0]!.lines).toEqual([{ account: "5000", debit: 2000, credit: 0 }, { account: "1300", debit: 0, credit: 2000 }]);
    expect(r.drafts[1]!.lines[0]).toEqual({ account: "1300", debit: 1000, credit: 0 });
    for (const d of r.drafts) expect(validateJournal(d, inn)).toBeUndefined();
  });
  it("refuses with no cost", () => {
    expect(postCogs([mv({})], [])).toHaveProperty("refusal");
  });
});

describe("postCapitalisation", () => {
  const c = (o: Partial<StockMovement>) => mv({ kind: "consumption", refType: "production-order", skuId: "mat-a", qty: -3, refId: "PO1", ...o });
  it("co-in to 1300, co-sg to 1320, from 1310", () => {
    const r = postCapitalisation([c({}), c({ ownerId: "co-sg", refId: "PO2" })], [ev("co-in", "mat-a", 10, 5000), ev("co-sg", "mat-a", 10, 2000)]);
    if (!("drafts" in r)) throw new Error(r.refusal);
    expect(r.drafts.map((d) => d.lines.map((l) => l.account))).toEqual([["1300", "1310"], ["1320", "1310"]]);
    expect(r.drafts[0]!.lines[0]!.debit).toBe(1500);
  });
  it("posts one row per roll as the same journal as one row of the total", () => {
    const costs = [ev("co-in", "mat-a", 400, 12_480_000)];
    const lines = (rows: StockMovement[]) => {
      const r = postCapitalisation(rows, costs);
      if (!("drafts" in r)) throw new Error(r.refusal);
      return r.drafts.map((d) => d.lines);
    };
    expect(lines([c({ qty: -245 }), c({ qty: -145 })])).toEqual(lines([c({ qty: -390 })]));
    expect(lines([c({ qty: -390 })])[0]![0]!.debit).toBe(12_168_000);
  });
  // 12_480_004 over 400 does not divide, so costing 130 three times would lose a paisa.
  const rolls = [c({ qty: -130 }), c({ qty: -130 }), c({ qty: -130 }), c({ skuId: "mat-b", qty: -7 })];
  const whole = [c({ qty: -390 }), c({ skuId: "mat-b", qty: -7 })];
  const uneven = [ev("co-in", "mat-a", 400, 12_480_004), ev("co-in", "mat-b", 10, 1003)];
  it("posts three rolls and another material as one row each", () => {
    const r = postCapitalisation(rolls, uneven);
    expect(r).toEqual(postCapitalisation(whole, uneven));
    expect("drafts" in r && r.drafts[0]!.lines[0]!.debit).toBe(12_168_004 + 702);
  });
  it("writes off rolls as one row each", () => {
    const order = { id: "PO1", number: "PRD-1" };
    const r = postWipWriteOff(rolls, uneven, order);
    expect(r).toEqual(postWipWriteOff(whole, uneven, order));
    expect("drafts" in r && r.drafts[0]!.lines[0]!.debit).toBe(12_168_004 + 702);
  });
  it("names a material with no average", () => {
    const r = postCapitalisation([c({})], []);
    expect(r).toMatchObject({ refusal: expect.stringContaining("mat-a") });
  });
});

describe("customs transfer", () => {
  const pair = (from = "co-sg", to = "co-in") => [mv({ kind: "owner-change", refType: undefined, refId: "OC1", ownerId: from, qty: -4 }), mv({ kind: "owner-change", refType: undefined, refId: "OC1", ownerId: to, qty: 4 })] as const;
  const costs = [ev("co-sg", "sku-a", 10, 1000)];
  const rates = [{ from: "SGD", to: "INR", date: "2026-01-01", rate: 62.5 }];
  it("transfer price rounds half up", () => {
    expect(transferPrice(1005, sg)).toBe(1106);
  });
  it("posts both sides, placeholder flagged", () => {
    const r = postCustomsTransfer(pair(), costs, [sg, inn], rates);
    if (!("drafts" in r)) throw new Error(r.refusal);
    const [a, b] = r.drafts;
    expect(a!.lines).toEqual([
      { account: "1250", debit: 440, credit: 0 }, { account: "5010", debit: 400, credit: 0 },
      { account: "4100", debit: 0, credit: 440 }, { account: "1320", debit: 0, credit: 400 },
    ]);
    expect(b!.lines).toEqual([{ account: "1300", debit: 27500, credit: 0 }, { account: "2500", debit: 0, credit: 27500 }]);
    expect(a!.placeholder && b!.placeholder).toBe(true);
    expect(validateJournal(a!, sg) ?? validateJournal(b!, inn)).toBeUndefined();
    const c = postCustomsTransfer(pair(), costs, [book("co-sg", "SGD", "confirmed"), inn], rates);
    expect("drafts" in c && c.drafts.some((d) => d.placeholder)).toBe(false);
  });
  it("refuses other directions, missing rate, missing cost", () => {
    expect(postCustomsTransfer(pair("co-in", "co-sg"), costs, [sg, inn], rates)).toHaveProperty("refusal");
    expect(postCustomsTransfer(pair(), costs, [sg, inn], [])).toHaveProperty("refusal");
    expect(postCustomsTransfer(pair(), [], [sg, inn], rates)).toHaveProperty("refusal");
  });
});

describe("quantityEvents", () => {
  const row = (kind: Movement["kind"], qty: number, o: Partial<Movement> = {}) => mv({ kind, qty, ...(o as Partial<StockMovement>) }) as Movement;

  it("nets each owner, SKU and day, and leaves out arrivals with a cost and moves inside one owner", () => {
    const events = quantityEvents([
      row("receipt", 10),
      row("owner-change", 4),
      row("conversion", 2),
      row("transfer-out", -3),
      row("transfer-in", 3),
      row("sale", -2),
      row("sale-return", 1),
      row("owner-change", -4, { ownerId: "co-sg" }),
      row("opening", 7, { skuId: "sku-b" }),
    ]);
    expect(events.map((e) => [e.companyId, e.skuId, e.kind, "qty" in e ? e.qty : 0, e.date, e.seq])).toEqual([
      ["co-in", "sku-a", "issue", 1, "2026-02-01", 1_000_000],
      ["co-sg", "sku-a", "issue", 4, "2026-02-01", 1_000_001],
      ["co-in", "sku-b", "stock-in", 7, "2026-02-01", 1_000_002],
    ]);
  });
});
