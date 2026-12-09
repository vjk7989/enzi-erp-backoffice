import { describe, expect, it } from "vitest";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import receipts from "@/src/data/seed/buying/receipts.json";
import fx from "@/src/data/seed/fx.json";
import materials from "@/src/data/seed/materials.json";
import suppliers from "@/src/data/seed/suppliers.json";
import { canReceive, latestRateToInr, lineDifference, lineDifferenceValue, lineMaxReceivable, poTotals, receivedPct, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";

const all = pos as unknown as PurchaseOrder[];
const PRE_RECEIPT = ["draft", "sent", "confirmed", "in-production", "shipped", "cancelled"];

describe("seed integrity: receipts and orders agree", () => {
  it("every receipt points at an existing order and order line, in the line's unit", () => {
    for (const r of receipts) {
      const po = all.find((p) => p.id === r.poId);
      expect(po, r.number).toBeTruthy();
      for (const rl of r.lines) {
        const line = po!.lines.find((l) => l.id === rl.poLineId);
        expect(line, `${r.number} ${rl.poLineId}`).toBeTruthy();
        expect(rl.uom).toBe(line!.uom);
        expect(rl.materialId).toBe(line!.materialId);
      }
    }
  });

  it("posted receipts sum to each line's received quantity; drafts are not counted", () => {
    for (const p of all)
      for (const l of p.lines) {
        const posted = receipts
          .filter((r) => r.status === "posted" && r.poId === p.id)
          .flatMap((r) => r.lines)
          .filter((rl) => rl.poLineId === l.id)
          .reduce((s, rl) => s + rl.qty, 0);
        expect(posted, `${p.number} ${l.id}`).toBe(l.receivedQty);
      }
  });

  it("draft receipts are only against orders that can still take a delivery", () => {
    for (const r of receipts.filter((x) => x.status === "draft")) {
      const po = all.find((p) => p.id === r.poId)!;
      expect(canReceive(po), `${r.number} on ${po.number} (${po.status})`).toBe(true);
    }
  });

  it("receipt numbers are unique", () => {
    expect(new Set(receipts.map((r) => r.number)).size).toBe(receipts.length);
  });
});

describe("seed integrity: status matches the quantities", () => {
  it("orders before any receipt have nothing received or invoiced", () => {
    for (const p of all.filter((x) => PRE_RECEIPT.includes(x.status)))
      for (const l of p.lines) expect(l.receivedQty, p.number).toBe(0);
  });

  it("received orders have every line fully in", () => {
    for (const p of all.filter((x) => x.status === "received"))
      for (const l of p.lines) expect(l.receivedQty, p.number).toBeGreaterThanOrEqual(l.qty);
  });

  it("partly-received orders have something in and something still to come", () => {
    for (const p of all.filter((x) => x.status === "partly-received")) {
      expect(p.lines.some((l) => l.receivedQty > 0), p.number).toBe(true);
      expect(p.lines.some((l) => l.receivedQty < l.qty), p.number).toBe(true);
    }
  });

  it("no line has received more than its tolerance allows", () => {
    for (const p of all) for (const l of p.lines) expect(l.receivedQty, p.number).toBeLessThanOrEqual(lineMaxReceivable(l));
  });

  it("each order's fx rate is the latest rate for its currency", () => {
    for (const p of all) expect(p.fxRate, p.number).toBe(latestRateToInr(fx as never, p.currency));
  });

  it("each order's currency is its supplier's currency", () => {
    for (const p of all) expect(p.currency, p.number).toBe(suppliers.find((s) => s.id === p.supplierId)!.currency);
  });

  it("numbers run per company: PO-IN for India, PO-SG for Singapore", () => {
    for (const p of all) expect(p.number.startsWith(p.companyId === "co-sg" ? "PO-SG-" : "PO-IN-"), p.number).toBe(true);
  });
});

describe("seed integrity: PO-IN-000212 matches the design", () => {
  const p = all.find((x) => x.number === "PO-IN-000212")!;

  it("Core jersey in Ember from Shree Textiles, 1,200 m at ₹312, partly received", () => {
    expect(p.id).toBe("po-in-000212");
    expect(p.status).toBe("partly-received");
    expect(p.supplierId).toBe("sup-shree");
    expect(p.currency).toBe("INR");
    expect(p.lines).toHaveLength(1);
    const mat = materials.find((m) => m.id === p.lines[0].materialId)!;
    expect(mat.colour).toBe("Ember");
    expect(mat.name).toMatch(/jersey/i);
  });

  it("goods value ex-tax is ₹3,74,400", () => {
    expect(poTotals(p).subtotal).toBe(374400);
  });

  it("1,080 of 1,200 m received is 90%, short by 120 m worth ₹37,440", () => {
    const l = p.lines[0];
    expect(receivedPct(p)).toBe(90);
    expect(lineDifference(l)).toBe(-120);
    expect(lineDifferenceValue(l)).toBe(-37440);
  });

  it("one posted receipt brought the 1,080 m", () => {
    const rs = receipts.filter((r) => r.poId === p.id && r.status === "posted");
    expect(rs).toHaveLength(1);
    expect(rs[0].lines.reduce((s, l) => s + l.qty, 0)).toBe(1080);
  });
});
