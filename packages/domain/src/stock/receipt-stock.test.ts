import { describe, expect, it } from "vitest";
import type { Actor, PoLine, PurchaseOrder } from "../procurement/purchase-order";
import { claimTotals, receiptProblems, setClaim, shortQty, type Receipt } from "../procurement/receipt";
import { balances, type Movement, type NewMovement } from "./ledger";
import { customsOwnerChange, lineQcFromStock, lineSkuIds, reasonsFor, receiptMovements, receiptStock, releaseStock, skuIdFor } from "./receipt-stock";

const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const tee = { id: "mat-gar", name: "Pace Tee", kind: "garment" as const, styleCode: "pace-tee", colourCode: "ember" };
const fabric = { id: "mat-fab", name: "Jersey", kind: "fabric" as const };

const receipt = (over: Partial<Receipt> = {}): Receipt => ({
  id: "rcp-1",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000001",
  status: "posted",
  poId: "po1",
  locationId: "loc-bhiwandi",
  receivedOn: "2026-12-10",
  receivedBy: "x",
  notes: "",
  lines: [{ poLineId: "a", materialId: "mat-gar", uom: "pcs", qty: 30, qc: "awaiting-inspection", sizes: [{ size: "S", qty: 10 }, { size: "M", qty: 20 }] }],
  history: [],
  ...over,
});

const stamp = (m: NewMovement, i: number): Movement => ({ ...m, id: `m${i}`, createdAt: "t", updatedAt: "t" });
const ledger = (...batches: NewMovement[][]): Movement[] => batches.flat().map(stamp);

describe("garment receipt movements", () => {
  it("writes one awaiting-inspection receipt movement per SKU, owned by the buying company", () => {
    const out = receiptMovements(receipt(), "co-in", [tee], "Rajesh", "2026-12-10T00:00:00.000Z");
    expect(out.map((m) => [m.skuId, m.qty, m.state, m.ownerId, m.kind, m.refType, m.refId, m.locationId])).toEqual([
      ["sku-pace-tee-ember-s", 10, "awaiting-inspection", "co-in", "receipt", "receipt", "rcp-1", "loc-bhiwandi"],
      ["sku-pace-tee-ember-m", 20, "awaiting-inspection", "co-in", "receipt", "receipt", "rcp-1", "loc-bhiwandi"],
    ]);
  });

  it("posts fabric, trim and packaging lines as ready stock under the material id; damaged never posts", () => {
    const trim = { id: "mat-trim", name: "Zip", kind: "trim" as const };
    const r = receipt({
      lines: [
        { poLineId: "a", materialId: "mat-fab", uom: "m", qty: 500, qc: "awaiting-inspection", damagedQty: 20 },
        { poLineId: "b", materialId: "mat-trim", uom: "pcs", qty: 0, qc: "awaiting-inspection", damagedQty: 5 },
      ],
    });
    const out = receiptMovements(r, "co-in", [fabric, trim], "x", "2026-12-10T00:00:00.000Z");
    expect(out.map((m) => [m.skuId, m.qty, m.state, m.ownerId, m.kind, m.refId, m.locationId])).toEqual([["mat-fab", 500, "ready", "co-in", "receipt", "rcp-1", "loc-bhiwandi"]]);
  });

  it("refuses a garment that is not linked to a style, so the receipt is not posted", () => {
    expect(() => receiptMovements(receipt(), "co-in", [{ ...tee, styleCode: undefined }], "x", "2026-12-10T00:00:00.000Z")).toThrow(/not linked to a style/);
  });

  it("joins the same SKU on two lines into one movement and skips zero lines", () => {
    const l = receipt().lines[0];
    const r = receipt({ lines: [l, { ...l, poLineId: "b" }, { ...l, poLineId: "c", qty: 0, sizes: [] }] });
    const out = receiptMovements(r, "co-in", [tee], "x", "2026-12-10T00:00:00.000Z");
    expect(out.map((m) => m.qty)).toEqual([20, 40]);
  });

  it("maps sizes to SKU ids under the sku-<style>-<colour>-<size> contract", () => {
    expect(skuIdFor("pace-tee", "ember", "XL")).toBe("sku-pace-tee-ember-xl");
    expect(lineSkuIds(receipt().lines[0], tee)).toEqual(["sku-pace-tee-ember-s", "sku-pace-tee-ember-m"]);
    expect(lineSkuIds(receipt().lines[0], fabric as never)).toEqual([]);
  });
});

describe("size split validation", () => {
  const line: PoLine = { id: "a", materialId: "mat-gar", qty: 100, uom: "pcs", rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0 };
  const po = { id: "po1", status: "shipped", lines: [line] } as unknown as PurchaseOrder;
  it("flags sizes that do not add up to the quantity received", () => {
    const r = receipt({ status: "draft", lines: [{ ...receipt().lines[0], qty: 40 }] });
    expect(receiptProblems(r, po, actor("warehouse"))[0]).toMatch(/add up to the 40 pieces/);
  });
  it("accepts matching sizes", () => {
    expect(receiptProblems(receipt({ status: "draft" }), po, actor("warehouse"))).toEqual([]);
  });
});

describe("releaseStock", () => {
  const base = { source: { type: "receipt" as const, id: "rcp-1" }, skuId: "sku-pace-tee-ember-s", locationId: "loc-bhiwandi", ownerId: "co-in", at: "2026-12-11T00:00:00.000Z" };
  const received = receiptMovements(receipt(), "co-in", [tee], "x", "2026-12-10T00:00:00.000Z");

  it("moves pieces from awaiting inspection to the chosen state, tagged with the receipt", () => {
    const [out, into] = releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 4, by: actor("qc") });
    expect([out.state, out.qty, into.state, into.qty, into.refType, into.refId, into.kind]).toEqual(["awaiting-inspection", -4, "ready", 4, "receipt", "rcp-1", "state-change"]);
  });

  it("allows held to ready or rejected, but not held to held or back to awaiting", () => {
    expect(() => releaseStock({ ...base, from: "held", to: "ready", qty: 1, by: actor("founder") })).not.toThrow();
    expect(() => releaseStock({ ...base, from: "held", to: "rejected", defectTypeId: "d", qty: 1, by: actor("founder") })).not.toThrow();
    expect(() => releaseStock({ ...base, from: "held", to: "held", qty: 1, by: actor("qc") })).toThrow();
  });

  it("is refused for roles without stock.release and for a zero quantity", () => {
    for (const role of ["warehouse", "finance", "sourcing", "store", "auditor", "designer"] as const)
      expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 1, by: actor(role) })).toThrow(/Only quality control/);
    expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 0, by: actor("qc") })).toThrow();
  });

  it("supports partial release and held to ready on the receipt's stock", () => {
    const l = ledger(
      received,
      releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 6, by: actor("qc") }),
      releaseStock({ ...base, from: "awaiting-inspection", to: "held", defectTypeId: "d", qty: 4, by: actor("qc") }),
    );
    expect(receiptStock(l, "rcp-1").filter((r) => r.skuId === base.skuId).map((r) => [r.state, r.qty]).sort()).toEqual([["held", 4], ["ready", 6]]);
    const l2 = [...l, ...ledger(releaseStock({ ...base, from: "held", to: "ready", qty: 4, by: actor("qc") })).map((m, i) => ({ ...m, id: `n${i}` }))];
    expect(balances(l2, { skuId: base.skuId }).map((r) => [r.state, r.qty])).toEqual([["ready", 10]]);
  });
});

describe("what a line shows when its pieces are in different states", () => {
  const row = (state: string, qty: number, skuId = "s1") => ({ skuId, locationId: "l", state, ownerId: "co-in", qty, negative: false }) as never;
  it("is awaiting while anything waits, then held, then passed, then rejected", () => {
    expect(lineQcFromStock([row("ready", 5), row("held", 1), row("awaiting-inspection", 1)], ["s1"])).toBe("awaiting-inspection");
    expect(lineQcFromStock([row("ready", 5), row("held", 1)], ["s1"])).toBe("held");
    expect(lineQcFromStock([row("ready", 5), row("rejected", 1)], ["s1"])).toBe("passed");
    expect(lineQcFromStock([row("rejected", 2)], ["s1"])).toBe("rejected");
    expect(lineQcFromStock([row("ready", 5, "other")], ["s1"])).toBeNull();
  });
});

describe("owner change at customs", () => {
  const i = { skuId: "sku-pace-tee-ember-s", locationId: "loc-bhiwandi", country: "India", state: "ready" as const, qty: 5, at: "2026-12-11T00:00:00.000Z" };
  it("writes the paired movements co-sg to co-in", () => {
    const [a, b] = customsOwnerChange({ ...i, by: actor("finance") });
    expect([a.ownerId, a.qty, b.ownerId, b.qty, a.kind, a.state, b.state]).toEqual(["co-sg", -5, "co-in", 5, "owner-change", "ready", "ready"]);
  });
  it("is limited to head office and to places in India", () => {
    expect(() => customsOwnerChange({ ...i, by: actor("founder") })).not.toThrow();
    for (const role of ["warehouse", "qc", "store", "auditor", "designer"] as const) expect(() => customsOwnerChange({ ...i, by: actor(role) })).toThrow(/head office/);
    expect(() => customsOwnerChange({ ...i, country: "Singapore", by: actor("founder") })).toThrow(/India/);
  });
  it("tags the receipt when done from the inspection queue", () => {
    expect(customsOwnerChange({ ...i, receiptId: "rcp-1", by: actor("founder") })[0]).toMatchObject({ refType: "receipt", refId: "rcp-1" });
  });
});

describe("shipped, received and damaged", () => {
  const l = (qty: number, shippedQty?: number, damagedQty?: number) => ({ qty, shippedQty, damagedQty });
  it("short = shipped - received - damaged, never below zero, and zero without a dispatch note", () => {
    expect(shortQty(l(90, 100, 4))).toBe(6);
    expect(shortQty(l(100, 100, 0))).toBe(0);
    expect(shortQty(l(100, 90, 0))).toBe(0);
    expect(shortQty(l(90))).toBe(0);
  });
  it("totals across lines", () => {
    const r = receipt({ lines: [{ ...receipt().lines[0], qty: 90, shippedQty: 100, damagedQty: 4 }, { ...receipt().lines[0], qty: 10, shippedQty: 10, damagedQty: 2 }] });
    expect(claimTotals(r)).toEqual({ short: 6, damaged: 6 });
  });
  it("lets sourcing, finance and the founder set the claim, with history, and nobody else", () => {
    const r = receipt({ lines: [{ ...receipt().lines[0], qty: 90, shippedQty: 100, damagedQty: 0 }] });
    expect(setClaim(r, "claimed", actor("finance"), "2026-12-11T00:00:00.000Z")).toMatchObject({ claim: "claimed", history: [{ text: "Carrier claim: claimed" }] });
    for (const role of ["warehouse", "qc", "store", "auditor"] as const) expect(() => setClaim(r, "claimed", actor(role), "t")).toThrow();
  });
  it("refuses a claim when nothing is short or damaged, or the receipt is a draft", () => {
    expect(() => setClaim(receipt(), "claimed", actor("finance"), "t")).toThrow(/Nothing is short/);
    const r = receipt({ status: "draft", lines: [{ ...receipt().lines[0], qty: 90, shippedQty: 100 }] });
    expect(() => setClaim(r, "claimed", actor("finance"), "t")).toThrow(/Post the receipt/);
  });
});

describe("round 1 rules", () => {
  const AT = "2026-12-11T00:00:00.000Z";
  const line = receipt().lines[0];

  it("a garment line with pieces must have sizes", () => {
    const l = { id: "a", materialId: "mat-gar", qty: 100, uom: "pcs", rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0 };
    const po = { id: "po1", status: "shipped", lines: [l] } as unknown as PurchaseOrder;
    const draft = receipt({ status: "draft", lines: [{ ...line, qty: 10, sizes: undefined }] });
    expect(receiptProblems(draft, po, actor("warehouse"), new Set(["mat-gar"]))).toContain("A garment line needs its sizes.");
    expect(receiptProblems(draft, po, actor("warehouse"))).toEqual([]);
  });

  it("refuses a SKU that is not in the catalogue", () => {
    expect(() => receiptMovements(receipt(), "co-in", [tee], "x", AT, () => false)).toThrow(/not in the style catalogue/);
    expect(receiptMovements(receipt(), "co-in", [tee], "x", AT, () => true)).toHaveLength(2);
  });

  it("claims only move none, claimed, then settled or written off", () => {
    const r = (claim?: "none" | "claimed" | "settled" | "written-off") => receipt({ claim, lines: [{ ...line, qty: 90, shippedQty: 100 }] });
    expect(setClaim(r(), "claimed", actor("finance"), AT).claim).toBe("claimed");
    expect(setClaim(r("claimed"), "written-off", actor("finance"), AT).claim).toBe("written-off");
    for (const [from, to] of [["none", "settled"], ["claimed", "none"], ["claimed", "claimed"], ["settled", "claimed"], ["written-off", "settled"]] as const)
      expect(() => setClaim(r(from), to, actor("finance"), AT), `${from}>${to}`).toThrow(/cannot go to/);
  });

  it("releases and customs changes are whole pieces", () => {
    const base = { source: { type: "receipt" as const, id: "rcp-1" }, skuId: "s", locationId: "l", ownerId: "co-in", from: "awaiting-inspection" as const, to: "ready" as const, at: AT, by: actor("qc") };
    expect(() => releaseStock({ ...base, qty: 2.5 })).toThrow(/whole pieces/);
    expect(() => customsOwnerChange({ skuId: "s", locationId: "l", country: "India", state: "ready", qty: 2.5, at: AT, by: actor("founder") })).toThrow(/whole pieces/);
  });

  it("customs applies to ready stock only", () => {
    expect(() => customsOwnerChange({ skuId: "s", locationId: "l", country: "India", state: "awaiting-inspection", qty: 1, at: AT, by: actor("founder") })).toThrow(/Only ready stock/);
  });

  it("customs draws unbinned first, then bins, one pair per source", () => {
    const mv = (binId: string | undefined, qty: number): NewMovement => ({ at: AT, skuId: "s", locationId: "l", ...(binId ? { binId } : {}), state: "ready", ownerId: "co-sg", qty, kind: "opening", by: "x" });
    const stock = ledger([mv("B-02", 4), mv(undefined, 3), mv("A-01", 5)]);
    const out = customsOwnerChange({ skuId: "s", locationId: "l", country: "India", state: "ready", qty: 9, stock, at: AT, by: actor("founder") });
    expect(out.map((m) => [m.ownerId, m.binId ?? "", m.qty])).toEqual([["co-sg", "", -3], ["co-in", "", 3], ["co-sg", "A-01", -5], ["co-in", "A-01", 5], ["co-sg", "B-02", -1], ["co-in", "B-02", 1]]);
  });
});

describe("releaseStock of a transfer", () => {
  it("writes the decision against the transfer", () => {
    const moves = releaseStock({ source: { type: "transfer", id: "tr-1" }, skuId: "s", locationId: "l", ownerId: "co-in", from: "awaiting-inspection", to: "rejected", defectTypeId: "d", qty: 2, at: "2026-12-11T00:00:00.000Z", by: actor("qc") });
    expect(moves.map((m) => [m.refType, m.refId, m.state, m.qty])).toEqual([["transfer", "tr-1", "awaiting-inspection", -2], ["transfer", "tr-1", "rejected", 2]]);
  });
});

describe("reason on hold and reject", () => {
  const base = { source: { type: "receipt" as const, id: "rcp-1" }, skuId: "s", locationId: "l", ownerId: "co-in", from: "awaiting-inspection" as const, qty: 2, at: "2026-12-12T00:00:00.000Z", by: actor("qc") };

  it("refuses a hold without a type, keeps the reason on both rows and finds it again", () => {
    expect(() => releaseStock({ ...base, to: "held" })).toThrow("Choose what is wrong before you hold or reject.");
    const moves = releaseStock({ ...base, to: "held", defectTypeId: "def-stain", note: " oil " });
    expect(moves.map((m) => [m.defectTypeId, m.reason])).toEqual([["def-stain", "oil"], ["def-stain", "oil"]]);
    const rows = moves.map((m, i) => ({ ...m, id: `m${i}`, createdAt: m.at, updatedAt: m.at }));
    expect(reasonsFor(rows, { source: base.source, skuId: "s", state: "held" })).toEqual([{ defectTypeId: "def-stain", note: "oil", qty: 2, at: base.at, by: rows[1]!.by }]);
    expect(reasonsFor(rows, { source: base.source, skuId: "s", state: "rejected" })).toEqual([]);
  });

  it("lists every reason still there, newest first; pieces that leave come off the oldest", () => {
    const hold = (defectTypeId: string, qty: number, day: number) => releaseStock({ ...base, to: "held", defectTypeId, qty, at: `2026-12-${day}T00:00:00.000Z` });
    const moves = [...hold("shade", 2, 12), ...hold("stitch", 1, 13)];
    const read = (all: typeof moves) =>
      reasonsFor(all.map((m, i) => ({ ...m, id: `m${i}`, createdAt: m.at, updatedAt: m.at })), { source: base.source, skuId: "s", state: "held" }).map((r) => [r.defectTypeId, r.qty]);
    expect(read(moves)).toEqual([["stitch", 1], ["shade", 2]]);
    expect(read([...moves, ...releaseStock({ ...base, from: "held", to: "ready", qty: 2, at: "2026-12-14T00:00:00.000Z" })])).toEqual([["stitch", 1]]);
  });

  it("keeps none on a pass", () => {
    expect(releaseStock({ ...base, to: "ready", defectTypeId: "def-stain", note: "x" })[0]).not.toHaveProperty("defectTypeId");
  });
});
