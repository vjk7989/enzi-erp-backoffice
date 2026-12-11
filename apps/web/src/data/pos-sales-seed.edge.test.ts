// S3.3.5 edge cases: the till sales seed against the spec (store counts, sessions, tenders, invoices, SKUs) and a real-date ledger replay.
import { skusOf, type Style } from "@enzi/domain/product/style";
import { GST_REGISTRATIONS } from "@enzi/domain/sales/gst";
import { onHand, validateMovementBatch, type Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import { STORE_SERIES } from "@/src/modules/selling/tax-invoices/data";
import credit from "./seed/selling/credit-entries.json";
import loyalty from "./seed/selling/loyalty-entries.json";
import orderMoves from "./seed/selling/order-movements.json";
import posMoves from "./seed/selling/pos-movements.json";
import sales from "./seed/selling/pos-sales.json";
import invoices from "./seed/selling/tax-invoices-pos.json";
import sessions from "./seed/selling/till-sessions.json";
import locations from "./seed/locations.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import styles from "./seed/stock/styles.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const stamp = (m: object, i: number, tag: string) => ({ ...m, id: (m as { id?: string }).id ?? `${tag}${i}`, createdAt: "t", updatedAt: "t" }) as Movement;
const base = [...opening, ...transferMoves, ...receiptMoves, ...orderMoves].map((m, i) => stamp(m, i, "b"));
const sold = posMoves.map((m, i) => stamp(m, i, "p"));
const allStyles = styles as never as Style[];
const skuStyle = new Map(allStyles.flatMap((s) => skusOf(s).map((k) => [k.id, s] as const)));
const total = (s: (typeof sales)[number]) => Math.round(s.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0) * 100) / 100;
const byTime = [...sales].sort((a, b) => a.at.localeCompare(b.at) || a.number.localeCompare(b.number));
const r2 = (n: number) => Math.round(n * 100) / 100;

describe("edge: seeded till sales, by the spec", () => {
  it("Bandra 11, Khan Market 8, Indiranagar 7, Jubilee Hills 4 (round 1 decision)", () => {
    const per = Object.fromEntries(Object.keys(STORE_SERIES).map((id) => [id, sales.filter((s) => s.storeId === id).length]));
    expect(per).toEqual({ "loc-store-bandra": 11, "loc-store-khan": 8, "loc-store-indira": 7, "loc-store-jubilee": 4 });
  });

  it("all fall in the 14 days before 2026-12-11, none on or after it", () => {
    for (const s of sales) {
      expect(s.at >= "2026-11-27T00:00:00.000Z", s.number).toBe(true);
      expect(s.at < "2026-12-11T00:00:00.000Z", s.number).toBe(true);
      expect(new Date(s.at).toISOString()).toBe(s.at);
    }
  });

  it("numbers run 0001.. per store series in date order, with no gap or repeat; ids are unique and sale-prefixed", () => {
    for (const [storeId, series] of Object.entries(STORE_SERIES)) {
      const mine = byTime.filter((s) => s.storeId === storeId).map((s) => s.number);
      expect(mine).toEqual(mine.map((_, n) => `${series}-R-${String(n + 1).padStart(4, "0")}`));
    }
    expect(new Set(sales.map((s) => s.id)).size).toBe(sales.length);
    for (const s of sales) expect(s.id).toMatch(/^sale-/);
  });

  it("walk-ins only: no customer, cash or card tenders, the full price, change only from cash and never above it", () => {
    for (const s of sales) {
      expect("customerId" in s, s.number).toBe(false);
      for (const t of s.tenders) expect(["cash", "card"], s.number).toContain(t.method);
      for (const l of s.lines) expect(l.unitPrice, `${s.number} ${l.skuId}`).toBe(skuStyle.get(l.skuId)!.mrp);
      const cash = s.tenders.filter((t) => t.method === "cash").reduce((a, t) => a + t.amount, 0);
      const paid = r2(s.tenders.reduce((a, t) => a + t.amount, 0));
      expect(s.changeGiven, s.number).toBeGreaterThanOrEqual(0);
      expect(s.changeGiven, s.number).toBeLessThanOrEqual(cash);
      expect(r2(paid - s.changeGiven), s.number).toBe(total(s));
      for (const t of s.tenders.filter((x) => x.method === "card")) expect((t as { ref?: string }).ref, s.number).toBe("DEMO-APPROVED");
    }
  });

  it("no loyalty or store-credit entry points at a till sale", () => {
    const numbers = new Set(sales.map((s) => s.number));
    expect(loyalty.filter((e) => numbers.has(e.ref))).toEqual([]);
    expect(credit.filter((e) => numbers.has(e.ref))).toEqual([]);
  });

  it("sells no Pace Tee, no Flex Jogger and no SKU the transfer seed moves", () => {
    const moved = new Set(transferMoves.map((m) => m.skuId));
    for (const s of sales)
      for (const l of s.lines) {
        expect(l.skuId, s.number).not.toMatch(/^sku-(pace-tee|flex-jogger)-/);
        expect(moved.has(l.skuId), `${s.number} ${l.skuId}`).toBe(false);
      }
  });
});

describe("edge: seeded till sessions", () => {
  it("14 sessions (S3.3.6): 12 reviewed with no difference, Khan Market closed ₹200 short with a reason, Bandra open today", () => {
    expect(sessions).toHaveLength(14);
    const reviewed = sessions.filter((s) => s.status === "reviewed");
    expect(reviewed).toHaveLength(12);
    for (const s of reviewed) {
      expect(s.counted, s.id).toEqual(s.expected);
      expect("differenceReason" in s, s.id).toBe(false);
      expect(s.reviewNote?.trim(), s.id).toBeTruthy();
      expect(s.reviewedBy?.trim(), s.id).toBeTruthy();
      expect(s.closedAt! > s.openedAt, s.id).toBe(true);
    }
    const closed = sessions.filter((s) => s.status === "closed");
    expect(closed.map((s) => [s.id, s.storeId])).toEqual([["ses-seed-13", "loc-store-khan"]]);
    expect(r2(closed[0].expected!.cash - closed[0].counted!.cash)).toBe(200);
    expect(closed[0].differenceReason?.trim()).toBeTruthy();
    expect("reviewNote" in closed[0]).toBe(false);
    const open = sessions.filter((s) => s.status === "open");
    expect(open.map((s) => [s.id, s.storeId, s.openedAt])).toEqual([["ses-seed-14", "loc-store-bandra", "2026-12-11T04:30:00.000Z"]]);
    expect(["closedAt", "counted", "expected"].filter((k) => k in open[0])).toEqual([]);
    for (const s of sessions) expect(Object.keys(STORE_SERIES)).toContain(s.storeId);
    expect(new Set(sessions.map((s) => s.id)).size).toBe(sessions.length);
  });

  it("every sale falls inside its own store's session, between opening and closing", () => {
    for (const s of sales) {
      const ses = sessions.find((x) => x.id === s.sessionId);
      expect(ses, s.number).toBeDefined();
      expect(ses!.storeId, s.number).toBe(s.storeId);
      expect(s.at >= ses!.openedAt && s.at <= ses!.closedAt!, s.number).toBe(true);
    }
  });

  it("every reviewed session has a sale, the new seed sessions have none, and a store never has two sessions overlapping", () => {
    for (const ses of sessions.filter((s) => s.status === "reviewed")) expect(sales.some((s) => s.sessionId === ses.id), ses.id).toBe(true);
    for (const id of ["ses-seed-13", "ses-seed-14"]) expect(sales.filter((s) => s.sessionId === id), id).toEqual([]);
    const end = (s: (typeof sessions)[number]) => s.closedAt ?? "9999"; // an open session runs on
    for (const a of sessions)
      for (const b of sessions)
        if (a.id < b.id && a.storeId === b.storeId) expect(end(a) <= b.openedAt || end(b) <= a.openedAt, `${a.id} ${b.id}`).toBe(true);
  });

  it("for every closed or reviewed session, expected = float + cash in − change for cash, the sum of card tenders for card, zero for credit and points", () => {
    for (const ses of sessions.filter((s) => s.status !== "open")) {
      const mine = sales.filter((s) => s.sessionId === ses.id);
      const sum = (m: string) => r2(mine.flatMap((s) => s.tenders).filter((t) => t.method === m).reduce((a, t) => a + t.amount, 0));
      const change = r2(mine.reduce((a, s) => a + s.changeGiven, 0));
      expect(ses.expected, ses.id).toEqual({ cash: r2(ses.float + sum("cash") - change), card: sum("card"), "store-credit": 0, points: 0 });
    }
  });
});

describe("edge: seed dates are India dates", () => {
  const ist = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString(); // UTC+05:30, no DST
  it("every sale's invoice is dated the India day of its sale, and the sale falls within its session's IST hours on that day", () => {
    for (const s of sales) {
      const inv = invoices.find((i) => i.refId === s.number)!;
      const ses = sessions.find((x) => x.id === s.sessionId)!;
      expect(inv.date, s.number).toBe(ist(s.at).slice(0, 10));
      expect(ist(ses.openedAt).slice(0, 10), s.number).toBe(inv.date);
      expect(ist(s.at) >= ist(ses.openedAt) && ist(s.at) <= ist(ses.closedAt!), s.number).toBe(true);
      const hm = ist(s.at).slice(11, 16);
      expect(hm >= "10:00" && hm <= "21:00", `${s.number} at ${hm} IST`).toBe(true);
    }
  });
});

describe("edge: seeded till invoices", () => {
  it("exactly one invoice per sale, refType pos-sale, refId the sale number; no stray invoice", () => {
    const numbers = sales.map((s) => s.number).sort();
    expect(invoices.map((i) => i.refId).sort()).toEqual(numbers);
    for (const i of invoices) expect(i.refType, i.number).toBe("pos-sale");
    expect(new Set(invoices.map((i) => i.number)).size).toBe(invoices.length);
    expect(new Set(invoices.map((i) => i.id)).size).toBe(invoices.length);
  });

  it("each invoice's lines and total equal its sale; the tax adds up to the total", () => {
    for (const s of sales) {
      const inv = invoices.find((i) => i.refId === s.number)!;
      expect(inv.totals.total, s.number).toBe(total(s));
      expect(inv.lines.map((l) => [l.skuId, l.qty, l.total])).toEqual(s.lines.map((l) => [l.skuId, l.qty, r2(l.qty * l.unitPrice)]));
      expect(r2(inv.totals.taxable + inv.totals.cgst + inv.totals.sgst + inv.totals.igst), s.number).toBe(inv.totals.total);
      expect(inv.totals.igst, s.number).toBe(0);
    }
  });

  it("billed to a walk-in at the counter of the store's city, in the store's state, under its GSTIN", () => {
    for (const s of sales) {
      const inv = invoices.find((i) => i.refId === s.number)!;
      const reg = GST_REGISTRATIONS.find((r) => r.locationIds.includes(s.storeId))!;
      const city = (locations as { id: string; city?: string }[]).find((l) => l.id === s.storeId)!.city;
      expect(inv.recipient, s.number).toEqual({ name: "Walk-in customer", address: `Counter sale, ${city}, ${reg.state}` });
      expect(inv.placeOfSupply.stateCode, s.number).toBe(reg.stateCode);
      expect(inv.supplierGstin, s.number).toBe(reg.gstin);
      expect(inv.number.startsWith(`${reg.state}-${STORE_SERIES[s.storeId]}-2627-`), s.number).toBe(true);
      expect(inv.number.length).toBeLessThanOrEqual(16);
    }
  });
});

describe("edge: the pos movements replayed in real date order", () => {
  it("each sale's batch passes the ledger guard against everything that existed at that moment", () => {
    const done: Movement[] = [];
    for (const s of byTime) {
      const mine = sold.filter((m) => m.refId === s.number);
      const before = [...base.filter((m) => m.at <= s.at), ...done];
      expect(validateMovementBatch(before, mine), s.number).toEqual([]);
      done.push(...mine);
    }
  });

  it("at every sale, each line had that many pieces ready at the store (co-in owner)", () => {
    const done: Movement[] = [];
    for (const s of byTime) {
      const ledger = [...base.filter((m) => m.at <= s.at), ...done];
      for (const l of s.lines) expect(onHand(ledger, { skuId: l.skuId, locationId: s.storeId, state: "ready", ownerId: "co-in" }), `${s.number} ${l.skuId}`).toBeGreaterThanOrEqual(l.qty);
      done.push(...sold.filter((m) => m.refId === s.number));
    }
  });

  it("no store SKU balance is ever negative after the whole seed, and pos movement ids collide with no other seed", () => {
    const all = [...base, ...sold];
    for (const storeId of Object.keys(STORE_SERIES))
      for (const sku of new Set(sold.map((m) => m.skuId)))
        expect(onHand(all, { skuId: sku, locationId: storeId, state: "ready", ownerId: "co-in" }), `${sku} ${storeId}`).toBeGreaterThanOrEqual(0);
    const ids = all.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sold.every((m) => /^mv-pos-/.test(m.id))).toBe(true);
  });
});
