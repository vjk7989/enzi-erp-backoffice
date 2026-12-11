// S3.3.5: the seeded till sales, their sale movements and their invoices agree with the real ledger and with each other.
import { skusOf } from "@enzi/domain/product/style";
import { GST_REGISTRATIONS } from "@enzi/domain/sales/gst";
import { planSale } from "@enzi/domain/sales/pos-sale";
import { expectedAmounts } from "@enzi/domain/sales/till";
import { balances, type Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import { STORE_SERIES } from "@/src/modules/selling/tax-invoices/data";
import { styleOfSku } from "@/src/modules/selling/till/data";
import orderMoves from "./seed/selling/order-movements.json";
import posMoves from "./seed/selling/pos-movements.json";
import sales from "./seed/selling/pos-sales.json";
import invoices from "./seed/selling/tax-invoices-pos.json";
import sessions from "./seed/selling/till-sessions.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import styles from "./seed/stock/styles.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const stamp = (m: object, i: number) => ({ ...m, id: (m as { id?: string }).id ?? `m${i}`, createdAt: "t", updatedAt: "t" }) as Movement;
const base = [...opening, ...transferMoves, ...receiptMoves, ...orderMoves].map(stamp);
const sold = posMoves.map(stamp);
const styleOf = styleOfSku(styles as never);
const byTime = [...sales].sort((a, b) => a.at.localeCompare(b.at));

describe("seeded till sales", () => {
  it("about 30 sales in the two weeks before 2026-12-11, across the four stores", () => {
    expect(sales).toHaveLength(30);
    expect(sales.every((s) => s.at >= "2026-11-27" && s.at < "2026-12-11")).toBe(true);
    expect(new Set(sales.map((s) => s.storeId))).toEqual(new Set(Object.keys(STORE_SERIES)));
    expect(new Set(sales.map((s) => s.number)).size).toBe(30);
  });

  it("replays in real date order: each sale re-plans to its own movements from the stock that existed then", () => {
    const done: Movement[] = [];
    for (const s of byTime) {
      const session = sessions.find((x) => x.id === s.sessionId)!;
      const plan = planSale(
        { id: s.number, number: s.number, at: s.at, by: "seed", lines: s.lines.map(({ skuId, qty }) => ({ skuId, qty })), tenders: s.tenders.map(({ method, amount }) => ({ method: method as "cash" | "card", amount })) },
        { session: { ...session, status: "open" } as never, styleOf, ledger: [...base.filter((m) => m.at <= s.at), ...done], points: [], credit: [] },
      );
      if (!plan.ok) throw new Error(`${s.number}: ${plan.error}`);
      const mine = sold.filter((m) => m.refId === s.number);
      const key = (m: { skuId: string; binId?: string | null; qty: number }) => `${m.skuId}|${m.binId ?? ""}|${m.qty}`;
      expect(mine.map(key).sort()).toEqual(plan.movements.map(key).sort());
      expect(plan.sale).toMatchObject({ lines: s.lines, changeGiven: s.changeGiven });
      done.push(...mine);
    }
  });

  it("every sale movement is a till sale out of ready at its store, dated with its sale", () => {
    for (const m of sold) {
      const s = sales.find((x) => x.number === m.refId)!;
      expect(m).toMatchObject({ kind: "sale", refType: "pos-sale", state: "ready", locationId: s.storeId, at: s.at, ownerId: "co-in" });
      expect(m.qty).toBeLessThan(0);
    }
    for (const s of sales) expect(-sold.filter((m) => m.refId === s.number).reduce((a, m) => a + m.qty, 0)).toBe(s.lines.reduce((a, l) => a + l.qty, 0));
  });

  it("no store balance goes below zero walking the whole ledger in date order", () => {
    const all = [...base, ...sold].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    for (let i = 1; i <= all.length; i++) {
      if (i < all.length && all[i].at === all[i - 1].at) continue;
      if (!all[i - 1].locationId.startsWith("loc-store")) continue;
      for (const r of balances(all.slice(0, i), { locationId: all[i - 1].locationId })) expect(r.qty, `${r.skuId} ${r.state} at ${all[i - 1].at}`).toBeGreaterThanOrEqual(0);
    }
  });

  it("each sale has an invoice; numbers are consecutive per store series, in date order", () => {
    expect(invoices).toHaveLength(sales.length);
    for (const [storeId, series] of Object.entries(STORE_SERIES)) {
      const reg = GST_REGISTRATIONS.find((r) => r.locationIds.includes(storeId))!;
      const mine = byTime.filter((s) => s.storeId === storeId);
      const bill = mine.map((s) => invoices.find((i) => i.refId === s.number)!);
      expect(bill.map((i) => i.number)).toEqual(mine.map((_, n) => `${reg.state}-${series}-2627-${String(n + 1).padStart(5, "0")}`));
      for (const [n, i] of bill.entries()) {
        expect(i).toMatchObject({ refType: "pos-sale", date: mine[n].at.slice(0, 10), supplierGstin: reg.gstin });
        expect(i.totals).toMatchObject({ igst: 0, total: mine[n].lines.reduce((a, l) => a + l.qty * l.unitPrice, 0) });
        expect(i.placeOfSupply.stateCode).toBe(reg.stateCode);
      }
    }
  });

  it("every sale sits in a reviewed session of its own store whose expected amounts match its sales", () => {
    for (const s of sales) {
      const ses = sessions.find((x) => x.id === s.sessionId)!;
      expect(ses.storeId).toBe(s.storeId);
      expect(s.at.slice(0, 10)).toBe(ses.openedAt.slice(0, 10));
      expect(ses.status).toBe("reviewed");
    }
    for (const ses of sessions.filter((x) => x.status !== "open")) expect(ses.expected).toEqual(expectedAmounts(ses, sales.filter((s) => s.sessionId === ses.id) as never));
  });

  it("sells no SKU that does not exist", () => {
    const known = new Set((styles as never as Parameters<typeof skusOf>[0][]).flatMap((s) => skusOf(s).map((k) => k.id)));
    for (const s of sales) for (const l of s.lines) expect(known.has(l.skuId)).toBe(true);
  });
});
