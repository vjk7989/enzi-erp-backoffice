// S3.4.1 edge: the customer-return seed (8 returns) against its movements, credit note, credit and points entries, orders and shipments.
import { CustomerReturnSchema } from "@enzi/domain/sales/customer-return";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import type { Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import creditEntries from "./seed/selling/credit-entries.json";
import creditNotes from "./seed/selling/credit-notes.json";
import returnSeed from "./seed/selling/customer-returns.json";
import loyalty from "./seed/selling/loyalty-entries.json";
import orderMoves from "./seed/selling/order-movements.json";
import orders from "./seed/selling/orders-shipped.json";
import posMoves from "./seed/selling/pos-movements.json";
import returnMoves from "./seed/selling/return-movements.json";
import shipments from "./seed/selling/shipments.json";
import shippedMoves from "./seed/selling/shipped-movements.json";
import webInvoices from "./seed/selling/tax-invoices-web.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import historyMoves from "./seed/stock/sales-history-movements.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const rets = returnSeed as unknown as (import("@enzi/domain/sales/customer-return").CustomerReturn & { number?: string; shipmentId?: string; creditNoteId?: string })[];
const deliveredOn = (orderId: string) =>
  shipments
    .filter((s) => s.orderId === orderId && s.status === "delivered")
    .map((s) => s.history.find((h) => h.text === "Delivered")!.at)
    .sort()[0];

describe("edge: the customer-return seed", () => {
  it("holds the 8 returns of the spec, in order, each parsing", () => {
    expect(rets.map((r) => [r.number, r.type, r.status])).toEqual([
      ["RET-000001", "web", "refunded"],
      ["RET-000002", "web", "inspected"],
      ["RET-000003", "web", "received"],
      ["RET-000004", "web", "declined"],
      ["RET-000005", "rto", "received"],
      ["RET-000006", "web", "in-transit"],
      ["RET-000007", "web", "approved"],
      ["RET-000008", "web", "requested"],
    ]);
    for (const r of rets) expect(CustomerReturnSchema.safeParse({ ...r, createdAt: "t", updatedAt: "t" }).error?.issues, r.id).toBeUndefined(); // the store stamps these on load
  });

  it("RET numbers and ids are unique and every return is at Bhiwandi", () => {
    expect(new Set(rets.map((r) => r.number)).size).toBe(rets.length);
    expect(new Set(rets.map((r) => r.id)).size).toBe(rets.length);
    for (const r of rets) expect(r.locationId, r.id).toBe("loc-bhiwandi");
  });

  it("each return ties to its seeded order, number and customer; only the declined one has a decline reason", () => {
    for (const r of rets) {
      const o = orders.find((x) => x.id === r.orderId);
      expect([o?.number, o?.customerId], r.id).toEqual([r.orderNumber, r.customerId]);
      for (const l of r.lines) expect(o!.lines.some((x) => x.skuId === l.skuId), `${r.id} ${l.skuId}`).toBe(true);
      expect(!!r.declineReason?.trim(), r.id).toBe(r.status === "declined");
    }
  });

  it("web returns claim only delivered pieces; the RTO names its received-back shipment, which no other return names", () => {
    for (const r of rets.filter((x) => x.type === "web")) expect(deliveredOn(r.orderId), r.id).toBeDefined();
    const rto = rets.filter((x) => x.type === "rto");
    expect(rto.map((r) => r.shipmentId)).toEqual(["shp-seed-05"]);
    expect(shipments.find((s) => s.id === "shp-seed-05")!.status).toBe("rto-received");
    expect(rets.filter((r) => r.shipmentId).length).toBe(1);
    // What the RTO panel lists: rto-in-transit shipments with no return.
    const taken = new Set(rets.map((r) => r.shipmentId));
    expect(shipments.filter((s) => s.status === "rto-in-transit" && !taken.has(s.id)).map((s) => s.id)).toEqual(["shp-seed-06"]);
  });

  it("each order's returnedQty equals the pieces claimed by its returns that are not declined", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        const claimed = rets.filter((r) => r.orderId === o.id && r.status !== "declined").flatMap((r) => r.lines).filter((x) => x.skuId === l.skuId).reduce((s, x) => s + x.qty, 0);
        expect(l.returnedQty, `${o.number} ${l.skuId}`).toBe(claimed);
        expect(l.returnedQty, `${o.number} ${l.skuId}`).toBeLessThanOrEqual(l.shippedQty);
      }
    }
  });

  it("only received, inspected and refunded returns have a sale-return movement in; inspected and refunded ones also moved out of awaiting-inspection", () => {
    for (const r of rets) {
      const mine = returnMoves.filter((m) => m.refId === r.id);
      const arrived = ["received", "inspected", "refunded"].includes(r.status);
      const ins = mine.filter((m) => m.kind === "sale-return");
      expect(ins.reduce((s, m) => s + m.qty, 0), r.id).toBe(arrived ? r.lines.reduce((s, l) => s + l.qty, 0) : 0);
      const out = mine.filter((m) => m.kind === "state-change" && m.state === "awaiting-inspection").reduce((s, m) => s - m.qty, 0);
      expect(out, r.id).toBe(["inspected", "refunded"].includes(r.status) ? r.lines.reduce((s, l) => s + l.qty, 0) : 0);
      for (const i of r.inspection ?? []) {
        for (const state of ["ready", "rework", "rejected"] as const) {
          const into = mine.filter((m) => m.kind === "state-change" && m.state === state && m.skuId === i.skuId).reduce((s, m) => s + m.qty, 0);
          expect(into, `${r.id} ${state}`).toBe(i[state]);
        }
      }
    }
  });

  it("return movements are dated after the order's delivery (or after shipping for the RTO) and not after 11 Dec", () => {
    for (const m of returnMoves) {
      const r = rets.find((x) => x.id === m.refId)!;
      const after = r.type === "rto" ? shipments.find((s) => s.id === r.shipmentId)!.history.at(-1)!.at : deliveredOn(r.orderId);
      expect(m.at > after, m.id).toBe(true);
      expect(m.at < "2026-12-12", m.id).toBe(true);
    }
  });

  it("the whole ledger replayed in real date order: no balance the return moves touch goes below zero", () => {
    const ledger = [...opening, ...transferMoves, ...receiptMoves, ...orderMoves, ...shippedMoves, ...posMoves, ...returnMoves, ...historyMoves] as unknown as Movement[];
    const key = (m: Movement) => [m.skuId, m.locationId, m.ownerId, m.state, m.binId ?? "", m.lotId ?? ""].join("|");
    const touched = new Set((returnMoves as unknown as Movement[]).map(key));
    const run = new Map<string, number>();
    const negatives: string[] = [];
    for (const { m } of ledger.map((m, i) => ({ m, i })).sort((a, b) => a.m.at.localeCompare(b.m.at) || a.i - b.i)) {
      if (!touched.has(key(m))) continue;
      const q = Math.round(((run.get(key(m)) ?? 0) + m.qty) * 1000) / 1000;
      run.set(key(m), q);
      if (q < 0) negatives.push(`${key(m)} at ${m.at} (${m.id}) = ${q}`);
    }
    expect(negatives).toEqual([]);
    expect(new Set(returnMoves.map((m) => m.id)).size).toBe(returnMoves.length);
  });

  it("each refunded return links its own credit note, against the invoice of its delivered shipment, for its own pieces and value", () => {
    const refunded = rets.filter((r) => r.status === "refunded");
    expect(refunded.map((r) => r.creditNoteId)).toEqual(["cn-seed-01"]);
    expect(new Set(refunded.map((r) => r.creditNoteId)).size).toBe(refunded.length);
    for (const r of rets.filter((x) => x.status !== "refunded")) expect([r.creditNoteId, r.refund], r.id).toEqual([undefined, undefined]);
    for (const r of refunded) {
      const cn = creditNotes.find((c) => c.id === r.creditNoteId)!;
      const shipped = shipments.filter((s) => s.orderId === r.orderId && s.status === "delivered").map((s) => s.invoiceId);
      const inv = webInvoices.find((i) => i.number === cn.originalInvoiceNumber)!;
      expect(shipped, r.id).toContain(inv.id);
      expect(cn.originalInvoiceDate).toBe(inv.date);
      expect(cn.lines.map((l) => [l.skuId, l.qty])).toEqual(r.lines.map((l) => [l.skuId, l.qty]));
      expect(cn.totals.total).toBe(r.refund!.value);
      const last = returnMoves.filter((m) => m.refId === r.id).map((m) => m.at.slice(0, 10)).sort().at(-1)!;
      expect(cn.date >= last && cn.date >= inv.date, r.id).toBe(true);
    }
  });

  it("the credit-note seed is one note numbered MH-CN-2627-00001 with a tax split that adds up", () => {
    expect(creditNotes.map((c) => c.number)).toEqual(["MH-CN-2627-00001"]);
    const cn = creditNotes[0];
    const r2 = (n: number) => Math.round(n * 100) / 100;
    expect(r2(cn.totals.taxable + cn.totals.cgst + cn.totals.sgst + cn.totals.igst)).toBe(cn.totals.total);
  });

  it("RET-000001's credit was issued for its refund and is still open: cus-002 holds ₹2,999", () => {
    const mine = creditEntries.filter((c) => c.customerId === "cus-002");
    expect(mine.map((c) => [c.kind, c.amount, c.ref])).toEqual([
      ["issue", 2999, "ret-seed-01"],
    ]);
    expect(creditBalance(creditEntries as never, "cus-002")).toBe(2999);
    expect(rets[0].refund).toEqual({ value: 2999, amount: 2999 });
  });

  it("the earlier credit balances are unchanged: cus-004 ₹1,500, cus-012 ₹2,499, cus-033 ₹999.50; cus-022 spent its goodwill credit to zero", () => {
    expect(["cus-004", "cus-012", "cus-033"].map((c) => creditBalance(creditEntries as never, c))).toEqual([1500, 2499, 999.5]);
    expect(creditBalance(creditEntries as never, "cus-022")).toBe(0);
    expect(new Set(creditEntries.map((c) => c.id)).size).toBe(creditEntries.length);
  });

  it("ENZ-100254 earned 138 points once; RET-000001 reversed 59 of them (its share), never more than earned", () => {
    const mine = loyalty.filter((p) => p.ref === "ENZ-100254");
    expect(mine.map((p) => [p.kind, p.points, p.customerId])).toEqual([
      ["earn", 138, "cus-002"],
      ["reverse", 59, "cus-002"],
    ]);
    const o = orders.find((x) => x.number === "ENZ-100254")!;
    const total = o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    expect(mine[1].points).toBe(Math.floor((138 * 2999) / total));
    expect(mine[0].at <= mine[1].at).toBe(true);
    expect(mine[0].at >= o.payment.paidAt.slice(0, 10)).toBe(true);
    expect(new Set(loyalty.map((p) => p.id)).size).toBe(loyalty.length);
  });
});
