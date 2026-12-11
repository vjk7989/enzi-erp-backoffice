// S2.3.2 seed consistency: PO-IN-000225, GRN-000018 and the receipt movements tell one story.
import { MaterialSchema } from "@enzi/domain";
import { claimTotals, ReceiptSchema, shortQty, type Receipt } from "@enzi/domain/procurement/receipt";
import { PurchaseOrderSchema, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { balances, MovementSchema, type Movement } from "@enzi/domain/stock/ledger";
import { lineQcFromStock, lineSkuIds, receiptStock } from "@enzi/domain/stock/receipt-stock";
import { describe, expect, it } from "vitest";
import pos from "./seed/buying/purchase-orders.json";
import receipts from "./seed/buying/receipts.json";
import materials from "./seed/materials.json";
import locations from "./seed/locations.json";
import suppliers from "./seed/suppliers.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import styles from "./seed/stock/styles.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const grn = receipts.find((r) => r.id === "rcp-000018") as unknown as Receipt;
const po = pos.find((p) => p.id === "po-in-000225") as unknown as PurchaseOrder;
const moves = receiptMoves as unknown as Movement[];
const all = [...opening, ...transferMoves, ...receiptMoves] as unknown as Movement[];
const jogger = materials.find((m) => m.id === "mat-gar-drift-jogger")!;
/** The store stamps seed records with createdAt/updatedAt when it loads them. */
const stamped = <T extends object>(x: T) => ({ ...x, createdAt: "t", updatedAt: "t" });
const size = (skuId: string) => skuId.split("-").pop()!.toUpperCase();

describe("edge: seed PO-IN-000225 and GRN-000018", () => {
  it("both parse with their schemas", () => {
    expect(PurchaseOrderSchema.safeParse(stamped(po)).success).toBe(true);
    expect(ReceiptSchema.safeParse(stamped(grn)).success).toBe(true);
  });

  it("PO-IN-000225 is a job-work order to Kavya for the Drift Jogger, partly received 300 of 600", () => {
    expect(po).toMatchObject({ number: "PO-IN-000225", kind: "job-work", supplierId: "sup-kavya", status: "partly-received", companyId: "co-in" });
    expect(suppliers.some((s) => s.id === po.supplierId)).toBe(true);
    expect(po.lines.map((l) => [l.materialId, l.qty, l.receivedQty])).toEqual([["mat-gar-drift-jogger", 600, 300]]);
  });

  it("the order's received qty equals what its posted receipts received in good condition (damaged excluded)", () => {
    const posted = (receipts as unknown as Receipt[]).filter((r) => r.poId === po.id && r.status === "posted");
    for (const l of po.lines) expect(posted.flatMap((r) => r.lines).filter((x) => x.poLineId === l.id).reduce((s, x) => s + x.qty, 0)).toBe(l.receivedQty);
  });

  it("GRN-000018 is posted at Bhiwandi against PO-IN-000225: shipped 303, received 300, damaged 1, short 2, claim none", () => {
    expect(grn).toMatchObject({ number: "GRN-000018", status: "posted", poId: "po-in-000225", locationId: "loc-bhiwandi" });
    expect(locations.find((l) => l.id === grn.locationId)?.country).toBe("India");
    const [l] = grn.lines;
    expect([l.shippedQty, l.qty, l.damagedQty, shortQty(l)]).toEqual([303, 300, 1, 2]);
    expect(claimTotals(grn)).toEqual({ short: 2, damaged: 1 });
    expect(grn.claim ?? "none").toBe("none");
  });

  it("the size split adds up to 300, without duplicates, within the style's sizes", () => {
    const sizes = grn.lines[0].sizes!;
    expect(sizes.reduce((s, x) => s + x.qty, 0)).toBe(grn.lines[0].qty);
    expect(new Set(sizes.map((s) => s.size)).size).toBe(sizes.length);
    const style = styles.find((s) => s.code === jogger.styleCode)!;
    for (const s of sizes) expect(style.sizes).toContain(s.size);
  });

  it("the drift jogger material is linked to a style and colour that exist in the catalogue", () => {
    expect(MaterialSchema.safeParse(stamped(jogger)).success).toBe(true);
    for (const m of materials.filter((x) => "styleCode" in x || "colourCode" in x)) {
      expect(m.kind).toBe("garment");
      const style = styles.find((s) => s.code === (m as { styleCode?: string }).styleCode);
      expect(style, m.id).toBeDefined();
      expect(style!.colours.map((c) => (typeof c === "string" ? c : (c as { code: string }).code))).toContain((m as { colourCode?: string }).colourCode);
    }
  });

  it("the PO and the receipt history both record the posting", () => {
    expect(po.history.some((h) => /GRN-000018 posted · 300 pcs/.test(h.text))).toBe(true);
    expect(grn.history.some((h) => /PO-IN-000225/.test(h.text))).toBe(true);
  });
});

describe("edge: seed receipt movements", () => {
  it("each parses, ids are unique across all ledger seeds, all point at GRN-000018", () => {
    for (const m of moves) expect(MovementSchema.safeParse(stamped(m)).success, m.id).toBe(true);
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    expect(moves.every((m) => m.refType === "receipt" && m.refId === grn.id)).toBe(true);
  });

  it("the receipt movements equal the size split: one per SKU, awaiting inspection, owner = the PO company, at the receipt place", () => {
    const rec = moves.filter((m) => m.kind === "receipt");
    expect(rec.map((m) => [size(m.skuId), m.qty]).sort()).toEqual(grn.lines[0].sizes!.map((s) => [s.size, s.qty]).sort());
    expect(rec.every((m) => m.state === "awaiting-inspection" && m.ownerId === po.companyId && m.locationId === grn.locationId)).toBe(true);
    expect(new Set(rec.map((m) => m.skuId))).toEqual(new Set(lineSkuIds(grn.lines[0], jogger as never)));
  });

  it("state changes come in pairs that cancel out (no pieces created or lost by QC)", () => {
    const changes = moves.filter((m) => m.kind === "state-change");
    expect(changes.length % 2).toBe(0);
    expect(changes.reduce((s, m) => s + m.qty, 0)).toBe(0);
    expect(moves.reduce((s, m) => s + m.qty, 0)).toBe(grn.lines[0].qty);
  });

  it("no balance goes below zero at any point, in time order", () => {
    const sorted = [...moves].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    for (let i = 1; i <= sorted.length; i++) for (const r of balances(sorted.slice(0, i))) expect(r.qty, `${r.skuId} ${r.state} after ${sorted[i - 1].id}`).toBeGreaterThanOrEqual(0);
    for (const r of balances(all)) expect(r.qty, `${r.skuId} ${r.locationId} ${r.state} ${r.ownerId}`).toBeGreaterThanOrEqual(0);
  });

  it("ends as agreed: S, L (50) and XXL ready; XS, M and L (30) awaiting; XL held; all owned by ENZI India", () => {
    const rows = receiptStock(all, grn.id).filter((r) => r.qty !== 0);
    expect(rows.map((r) => `${size(r.skuId)}:${r.state}:${r.qty}`).sort()).toEqual(
      ["S:ready:60", "L:ready:50", "XXL:ready:20", "XS:awaiting-inspection:20", "M:awaiting-inspection:80", "L:awaiting-inspection:30", "XL:held:40"].sort(),
    );
    expect(new Set(rows.map((r) => r.ownerId))).toEqual(new Set(["co-in"]));
  });

  it("the line's stored QC matches what the ledger derives", () => {
    const l = grn.lines[0];
    expect(lineQcFromStock(receiptStock(all, grn.id), lineSkuIds(l, jogger as never))).toBe(l.qc);
  });

  it("every SKU it writes exists in the style catalogue (style, colour and size)", () => {
    for (const m of moves) {
      const style = styles.find((s) => m.skuId.startsWith(`sku-${s.code}-`));
      expect(style, m.skuId).toBeDefined();
      expect(style!.sizes).toContain(size(m.skuId));
    }
  });
});
