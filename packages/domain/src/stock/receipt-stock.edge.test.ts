// S2.3.2 edge cases: garment receipts into the ledger, QC release, customs owner change, shipped vs received and the carrier claim.
import { describe, expect, it } from "vitest";
import type { Actor, PoLine, PurchaseOrder } from "../procurement/purchase-order";
import {
  CLAIM_STATUSES,
  claimTotals,
  postReceipt,
  receiptProblems,
  ReceiptSchema,
  setClaim,
  shortQty,
  SizeQtySchema,
  type ClaimStatus,
  type Receipt,
} from "../procurement/receipt";
import { balances, validateMovementBatch, type BalanceRow, type Movement, type NewMovement, type StockState } from "./ledger";
import { customsOwnerChange, lineQcFromStock, lineSkuIds, receiptMovements, receiptStock, RELEASE_TARGETS, releaseStock } from "./receipt-stock";

const AT = "2026-12-11T00:00:00.000Z";
const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const jogger = { id: "mat-gar", name: "Drift Jogger", kind: "garment" as const, styleCode: "flex-jogger", colourCode: "charcoal" };
const fabric = { id: "mat-fab", name: "Jersey", kind: "fabric" as const };

type Line = Receipt["lines"][number];
const gLine = (over: Partial<Line> = {}): Line => ({
  poLineId: "a",
  materialId: "mat-gar",
  uom: "pcs",
  qty: 30,
  qc: "awaiting-inspection",
  sizes: [
    { size: "S", qty: 10 },
    { size: "M", qty: 20 },
  ],
  ...over,
});
const receipt = (over: Partial<Receipt> = {}): Receipt => ({
  id: "rcp-1",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000001",
  status: "draft",
  poId: "po1",
  locationId: "loc-bhiwandi",
  receivedOn: "2026-12-10",
  receivedBy: "x",
  notes: "",
  lines: [gLine()],
  history: [],
  ...over,
});
const poLine: PoLine = { id: "a", materialId: "mat-gar", qty: 100, uom: "pcs", rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0 };
const po = { id: "po1", number: "PO-IN-1", status: "in-production", companyId: "co-in", lines: [poLine], history: [] } as unknown as PurchaseOrder;

let seq = 0;
const stamp = (batch: NewMovement[]): Movement[] => batch.map((m) => ({ ...m, id: `m${seq++}`, createdAt: "t", updatedAt: "t" }));
/** Appends like the ledger repository: refuses the whole batch when a balance would go below zero. */
const append = (ledger: Movement[], batch: NewMovement[]): Movement[] => {
  const problems = validateMovementBatch(ledger, batch);
  if (problems.length > 0) throw new Error(problems[0]);
  return [...ledger, ...stamp(batch)];
};
const received = () => stamp(receiptMovements(receipt(), "co-in", [jogger], "x", AT));
const sum = (rows: BalanceRow[], state: StockState, skuId?: string) => rows.filter((r) => r.state === state && (!skuId || r.skuId === skuId)).reduce((s, r) => s + r.qty, 0);

/* ---------------- size split ---------------- */

describe("edge: the size split must add up to the pieces received", () => {
  const problemsOf = (line: Partial<Line>) => receiptProblems(receipt({ lines: [gLine(line)] }), po, actor("warehouse"));

  it("qty − 1 and qty + 1 are refused; the exact sum is accepted", () => {
    expect(problemsOf({ qty: 31 })).toContain("The sizes of a garment line must add up to the 31 pieces received.");
    expect(problemsOf({ qty: 29 })).toContain("The sizes of a garment line must add up to the 29 pieces received.");
    expect(problemsOf({ qty: 30 })).toEqual([]);
  });

  it("postReceipt refuses a split that does not add up, so nothing is posted", () => {
    expect(() => postReceipt(receipt({ lines: [gLine({ qty: 31 })] }), po, actor("warehouse"), AT)).toThrow(/add up to the 31/);
  });

  it("an empty size list on a line with pieces is refused; on a zero line it is fine", () => {
    expect(problemsOf({ qty: 30, sizes: [] })[0]).toMatch(/add up to the 30/);
    const r = receipt({ lines: [gLine(), gLine({ poLineId: "a", qty: 0, sizes: [] })] });
    expect(receiptProblems(r, po, actor("warehouse"))).toEqual([]);
  });

  it("a size outside the style sizes, a zero-qty size and a decimal size are refused by the schema", () => {
    expect(SizeQtySchema.safeParse({ size: "XXXL", qty: 1 }).success).toBe(false);
    expect(SizeQtySchema.safeParse({ size: "s", qty: 1 }).success).toBe(false);
    expect(SizeQtySchema.safeParse({ size: "S", qty: 0 }).success).toBe(false);
    expect(SizeQtySchema.safeParse({ size: "S", qty: -1 }).success).toBe(false);
    expect(SizeQtySchema.safeParse({ size: "S", qty: 2.5 }).success).toBe(false);
    expect(SizeQtySchema.safeParse({ size: "XXL", qty: 1 }).success).toBe(true);
    const bad = { ...receipt(), lines: [gLine({ sizes: [{ size: "S", qty: 0 }, { size: "M", qty: 30 }] })] };
    expect(ReceiptSchema.safeParse(bad).success).toBe(false);
  });

  it("a decimal received qty can never match whole-piece sizes", () => {
    expect(problemsOf({ qty: 30.5 })[0]).toMatch(/add up to the 30.5/);
  });

  it("duplicate sizes are summed into one movement for that SKU (never two rows for the same SKU)", () => {
    const r = receipt({ lines: [gLine({ sizes: [{ size: "S", qty: 10 }, { size: "S", qty: 5 }, { size: "M", qty: 15 }] })] });
    expect(receiptProblems(r, po, actor("warehouse"))).toEqual([]);
    const out = receiptMovements(r, "co-in", [jogger], "x", AT);
    expect(out.map((m) => [m.skuId, m.qty])).toEqual([
      ["sku-flex-jogger-charcoal-s", 15],
      ["sku-flex-jogger-charcoal-m", 15],
    ]);
  });
});

/* ---------------- movements ---------------- */

describe("edge: what posting writes to the ledger", () => {
  it("garment without a style link, or with a style but no colour, is refused with a sentence", () => {
    for (const m of [{ ...jogger, styleCode: undefined }, { ...jogger, colourCode: undefined }, { ...jogger, styleCode: "", colourCode: "" }])
      expect(() => receiptMovements(receipt(), "co-in", [m], "x", AT)).toThrow("Drift Jogger is not linked to a style and colour, so its pieces cannot go into stock.");
  });

  it("an unlinked garment on a zero line does not block the rest of the receipt", () => {
    const linked = { ...jogger, id: "mat-ok" };
    const r = receipt({ lines: [gLine({ materialId: "mat-ok" }), gLine({ qty: 0, sizes: [] })] });
    expect(receiptMovements(r, "co-in", [linked, { ...jogger, styleCode: undefined }], "x", AT)).toHaveLength(2);
  });

  // S5.4 / ADR-047: non-garment material now posts ready stock under its own id; sizes sent by mistake are ignored.
  it("non-garment material posts one ready row under the material id, never garment SKUs, even if sizes were sent", () => {
    const r = receipt({ lines: [{ poLineId: "a", materialId: "mat-fab", uom: "m", qty: 30, qc: "awaiting-inspection", sizes: [{ size: "S", qty: 30 }] }] });
    expect(receiptMovements(r, "co-in", [fabric], "x", AT).map((m) => [m.skuId, m.state, m.qty])).toEqual([["mat-fab", "ready", 30]]);
    expect(lineSkuIds(r.lines[0], fabric as never)).toEqual([]);
  });

  it("every movement is a receipt, awaiting inspection, at the receipt place, owned by the PO company, positive and tagged", () => {
    const out = receiptMovements(receipt({ locationId: "loc-kavya" }), "co-sg", [jogger], "Rajesh", AT);
    for (const m of out)
      expect(m).toMatchObject({ kind: "receipt", state: "awaiting-inspection", locationId: "loc-kavya", ownerId: "co-sg", refType: "receipt", refId: "rcp-1", by: "Rajesh", at: AT });
    expect(out.every((m) => m.qty > 0 && m.binId === undefined)).toBe(true);
    expect(out.reduce((s, m) => s + m.qty, 0)).toBe(30);
  });

  it("damaged pieces never enter the ledger or the order's received qty", () => {
    const r = receipt({ lines: [gLine({ shippedQty: 35, damagedQty: 5 })] });
    expect(receiptMovements(r, "co-in", [jogger], "x", AT).reduce((s, m) => s + m.qty, 0)).toBe(30);
    expect(postReceipt(r, po, actor("warehouse"), AT).po.lines[0].receivedQty).toBe(30);
  });

  it("posting twice is refused the second time (the receipt is no longer a draft)", () => {
    const once = postReceipt(receipt(), po, actor("warehouse"), AT);
    expect(() => postReceipt(once.receipt, once.po, actor("warehouse"), AT)).toThrow("This receipt is already posted.");
  });
});

/* ---------------- release ---------------- */

describe("edge: releaseStock", () => {
  const base = { source: { type: "receipt" as const, id: "rcp-1" }, skuId: "sku-flex-jogger-charcoal-m", locationId: "loc-bhiwandi", ownerId: "co-in", at: AT };

  it("releasing more than is awaiting is refused by the ledger batch and nothing moves", () => {
    const l = received();
    expect(() => append(l, releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 21, by: actor("qc") }))).toThrow(/Not enough stock/);
    expect(append(l, releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 20, by: actor("qc") }))).toHaveLength(l.length + 2);
  });

  it("a quantity of 0, below 0 or not a number is refused", () => {
    for (const qty of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty, by: actor("qc") }), String(qty)).toThrow();
  });

  it("held stock may be rejected; held stock cannot be held again or go back to awaiting", () => {
    let l = append(received(), releaseStock({ ...base, from: "awaiting-inspection", to: "held", defectTypeId: "def-stain", qty: 20, by: actor("qc") }));
    l = append(l, releaseStock({ ...base, from: "held", to: "rejected", defectTypeId: "def-stain", qty: 20, by: actor("qc") }));
    expect(receiptStock(l, "rcp-1").filter((r) => r.skuId === base.skuId && r.qty !== 0).map((r) => [r.state, r.qty])).toEqual([["rejected", 20]]);
    expect(() => releaseStock({ ...base, from: "held", to: "held", qty: 1, by: actor("qc") })).toThrow();
    expect(() => releaseStock({ ...base, from: "held", to: "awaiting-inspection" as never, qty: 1, by: actor("qc") })).toThrow();
    expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "awaiting-inspection" as never, qty: 1, by: actor("qc") })).toThrow();
  });

  it("only awaiting and held may be released; ready, rejected or reserved stock is refused", () => {
    for (const from of ["ready", "rejected", "reserved", "on-the-way"])
      expect(() => releaseStock({ ...base, from: from as never, to: "ready", qty: 1, by: actor("qc") }), from).toThrow();
    expect(Object.keys(RELEASE_TARGETS).sort()).toEqual(["awaiting-inspection", "held"]);
  });

  it("is refused for every role without stock.release (anonymous too), allowed for qc and founder", () => {
    for (const role of ["sourcing", "finance", "warehouse", "store", "auditor", "designer"] as const)
      expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 1, by: actor(role) }), role).toThrow(/Only quality control/);
    expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 1, by: null as never })).toThrow();
    for (const role of ["qc", "founder"] as const) expect(() => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 1, by: actor(role) })).not.toThrow();
  });

  it("the same pieces released twice (queue and receipt page): the second batch is refused, no double release", () => {
    const decision = () => releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 20, by: actor("qc") });
    const l = append(received(), decision());
    expect(() => append(l, decision())).toThrow(/Not enough stock/);
    expect(sum(receiptStock(l, "rcp-1"), "ready", base.skuId)).toBe(20);
  });

  it("releases stay on the receipt's own stock; another receipt's movements do not count", () => {
    const other = stamp(receiptMovements({ ...receipt(), id: "rcp-2" }, "co-in", [jogger], "x", AT));
    const l = append([...received(), ...other], releaseStock({ ...base, from: "awaiting-inspection", to: "ready", qty: 5, by: actor("qc") }));
    expect(sum(receiptStock(l, "rcp-2"), "ready")).toBe(0);
    expect(sum(receiptStock(l, "rcp-1"), "ready")).toBe(5);
  });
});

/* ---------------- line QC derived from the ledger ---------------- */

describe("edge: the line's QC state for every mix of states", () => {
  const STATES = ["awaiting-inspection", "held", "ready", "rejected"] as const;
  const row = (state: StockState, qty = 1, skuId = "s1"): BalanceRow => ({ skuId, locationId: "l", state, ownerId: "co-in", qty, negative: false }) as BalanceRow;
  const expected = (set: readonly string[]) =>
    set.includes("awaiting-inspection") ? "awaiting-inspection" : set.includes("held") ? "held" : set.includes("ready") ? "passed" : "rejected";

  const combos = Array.from({ length: 15 }, (_, i) => STATES.filter((_, b) => i + 1 & (1 << b)));
  it.each(combos.map((c) => [c.join(" + "), c] as const))("%s", (_, set) => {
    expect(lineQcFromStock(set.map((s) => row(s)), ["s1"])).toBe(expected(set));
  });

  it("states spread over several SKUs of the line are combined", () => {
    expect(lineQcFromStock([row("ready", 5, "s1"), row("held", 1, "s2")], ["s1", "s2"])).toBe("held");
    expect(lineQcFromStock([row("ready", 5, "s1"), row("held", 1, "s2")], ["s1"])).toBe("passed");
  });

  it("rows at zero (all moved on) are ignored; no stock at all is null", () => {
    expect(lineQcFromStock([row("awaiting-inspection", 0), row("ready", 3)], ["s1"])).toBe("passed");
    expect(lineQcFromStock([row("awaiting-inspection", 0)], ["s1"])).toBeNull();
    expect(lineQcFromStock([], ["s1"])).toBeNull();
    expect(lineQcFromStock([row("ready", 3)], [])).toBeNull();
  });

  it("reserved and rework count as passed", () => {
    expect(lineQcFromStock([row("reserved", 2), row("rejected", 1)], ["s1"])).toBe("passed");
    expect(lineQcFromStock([row("rework", 2)], ["s1"])).toBe("passed");
  });

  it("follows the ledger through a whole inspection", () => {
    const skus = lineSkuIds(gLine(), jogger);
    const b = { source: { type: "receipt" as const, id: "rcp-1" }, locationId: "loc-bhiwandi", ownerId: "co-in", at: AT, by: actor("qc") };
    let l = received();
    expect(lineQcFromStock(receiptStock(l, "rcp-1"), skus)).toBe("awaiting-inspection");
    l = append(l, releaseStock({ ...b, skuId: skus[0], from: "awaiting-inspection", to: "held", defectTypeId: "def-stain", qty: 10 }));
    expect(lineQcFromStock(receiptStock(l, "rcp-1"), skus)).toBe("awaiting-inspection");
    l = append(l, releaseStock({ ...b, skuId: skus[1], from: "awaiting-inspection", to: "rejected", defectTypeId: "def-stain", qty: 20 }));
    expect(lineQcFromStock(receiptStock(l, "rcp-1"), skus)).toBe("held");
    l = append(l, releaseStock({ ...b, skuId: skus[0], from: "held", to: "ready", qty: 10 }));
    expect(lineQcFromStock(receiptStock(l, "rcp-1"), skus)).toBe("passed");
  });
});

/* ---------------- customs ---------------- */

describe("edge: change owner at customs (ready stock only, whole pieces, unbinned first then bins)", () => {
  const i = { skuId: "sku-flex-jogger-charcoal-s", locationId: "loc-bhiwandi", country: "India", state: "ready" as const, at: AT };
  /** ENZI Singapore's S pieces from a receipt, passed by QC: 10 ready, unbinned. */
  const sgReady = () => {
    const l = stamp(receiptMovements(receipt(), "co-sg", [jogger], "x", AT));
    return append(l, releaseStock({ source: { type: "receipt" as const, id: "rcp-1" }, skuId: i.skuId, locationId: i.locationId, ownerId: "co-sg", from: "awaiting-inspection", to: "ready", qty: 10, at: AT, by: actor("qc") }));
  };
  const change = (stock: Movement[], qty: number, over: Partial<typeof i> & { by?: Actor } = {}) => customsOwnerChange({ ...i, qty, stock, by: actor("finance"), ...over });
  const owners = (l: Movement[]) => balances(l, { skuId: i.skuId, state: "ready" }).filter((r) => r.qty !== 0).map((r) => `${r.ownerId}:${r.binId ?? "-"}:${r.qty}`).sort();
  const opening = (qty: number, binId?: string): NewMovement => ({ at: AT, skuId: i.skuId, locationId: i.locationId, ...(binId ? { binId } : {}), state: "ready", ownerId: "co-sg", qty, kind: "opening", refId: "o", by: "seed" });

  it("on stock already owned by ENZI India it is refused (no ENZI Singapore balance to take from)", () => {
    const l = append(received(), releaseStock({ source: { type: "receipt" as const, id: "rcp-1" }, skuId: i.skuId, locationId: i.locationId, ownerId: "co-in", from: "awaiting-inspection", to: "ready", qty: 10, at: AT, by: actor("qc") }));
    expect(() => append(l, change(l, 1))).toThrow(/owner co-sg; this would leave -1/);
  });

  it("awaiting-inspection (or held) stock is refused: quality control comes first", () => {
    const l = stamp(receiptMovements(receipt(), "co-sg", [jogger], "x", AT));
    for (const state of ["awaiting-inspection", "held", "rejected"] as const)
      expect(() => change(l, 1, { state: state as never }), state).toThrow(/Only ready stock/);
  });

  it("at a place outside India it is refused, whatever the role", () => {
    for (const country of ["Singapore", "Sri Lanka", "", "india"])
      expect(() => change(sgReady(), 1, { country, by: actor("founder") }), country).toThrow(/India/);
  });

  it("more than ENZI Singapore owns is refused; exactly all of it is fine", () => {
    const l = sgReady();
    expect(() => append(l, change(l, 11))).toThrow(/Not enough stock/);
    expect(owners(append(l, change(l, 10)))).toEqual(["co-in:-:10"]);
  });

  it("a double click: the second change of the same pieces is refused", () => {
    const l = append(sgReady(), change(sgReady(), 10));
    expect(() => append(l, change(l, 10))).toThrow(/Not enough stock/);
  });

  it("zero, negative or fractional pieces are refused; sourcing may (stock.adjust), qc may not", () => {
    for (const qty of [0, -5, 2.5]) expect(() => change(sgReady(), qty, { by: actor("founder") }), String(qty)).toThrow();
    expect(() => change(sgReady(), 1, { by: actor("sourcing") })).not.toThrow();
    expect(() => change(sgReady(), 1, { by: actor("qc") })).toThrow(/head office/);
  });

  it("draws unbinned stock first, then bins in code order, one owner-change pair per source", () => {
    const l = append([], [opening(3), opening(4, "B-02"), opening(5, "A-01")]);
    const out = change(l, 9);
    expect(out).toHaveLength(6);
    expect(out.filter((m) => m.qty < 0).map((m) => [m.binId ?? "-", m.qty])).toEqual([["-", -3], ["A-01", -5], ["B-02", -1]]);
    expect(out.every((m) => m.kind === "owner-change" && m.state === "ready")).toBe(true);
    expect(owners(append(l, out))).toEqual(["co-in:-:3", "co-in:A-01:5", "co-in:B-02:1", "co-sg:B-02:3"]);
  });

  it("binned stock alone can be changed (the bin is kept on both sides)", () => {
    const l = append([], [opening(4, "A-01")]);
    expect(owners(append(l, change(l, 4)))).toEqual(["co-in:A-01:4"]);
  });

  it("with a receipt the pieces stay on the receipt's stock", () => {
    const l = sgReady();
    const out = customsOwnerChange({ ...i, qty: 4, receiptId: "rcp-1", stock: l, by: actor("finance") });
    const rows = receiptStock(append(l, out), "rcp-1").filter((r) => r.skuId === i.skuId && r.qty !== 0);
    expect(rows.map((r) => [r.ownerId, r.qty]).sort()).toEqual([["co-in", 4], ["co-sg", 6]]);
  });
});

/* ---------------- shipped, short, damaged, claim ---------------- */

describe("edge: short and damaged", () => {
  const l = (qty: number, shippedQty?: number, damagedQty?: number) => ({ qty, shippedQty, damagedQty });

  it("short 0 but damaged > 0 still makes a claim worth raising", () => {
    const r = receipt({ status: "posted", lines: [gLine({ shippedQty: 31, damagedQty: 1 })] });
    expect(claimTotals(r)).toEqual({ short: 0, damaged: 1 });
    expect(setClaim(r, "claimed", actor("finance"), AT).claim).toBe("claimed");
  });

  it("shipped not recorded means short 0, whatever is received or damaged", () => {
    expect(shortQty(l(0))).toBe(0);
    expect(shortQty(l(10, undefined, 3))).toBe(0);
    expect(shortQty(l(0, 0, 0))).toBe(0);
  });

  it("shipped 0 with pieces received (no dispatch count) is never a negative short", () => {
    expect(shortQty(l(10, 0, 0))).toBe(0);
  });

  it("decimals do not leave float noise", () => {
    expect(shortQty(l(10.1, 10.3, 0.1))).toBe(0.1);
    expect(claimTotals({ lines: [gLine({ qty: 0.1, shippedQty: 0.3, damagedQty: 0.1 }), gLine({ qty: 0.2, shippedQty: 0.4, damagedQty: 0.1 })] })).toEqual({ short: 0.2, damaged: 0.2 });
  });

  it("negative shipped or damaged is refused before posting", () => {
    expect(receiptProblems(receipt({ lines: [gLine({ damagedQty: -1 })] }), po, actor("warehouse"))).toContain("Shipped and damaged pieces cannot be negative.");
    expect(receiptProblems(receipt({ lines: [gLine({ shippedQty: -1 })] }), po, actor("warehouse"))).toContain("Shipped and damaged pieces cannot be negative.");
  });
});

describe("edge: carrier claim transitions (none → claimed → settled or written off)", () => {
  const shortReceipt = (claim?: ClaimStatus) => receipt({ status: "posted", claim, lines: [gLine({ shippedQty: 33, damagedQty: 1 })] });
  const ALLOWED: Record<ClaimStatus, ClaimStatus[]> = { none: ["claimed"], claimed: ["settled", "written-off"], settled: [], "written-off": [] };

  for (const from of CLAIM_STATUSES)
    for (const to of CLAIM_STATUSES) {
      const ok = ALLOWED[from].includes(to);
      it(`${from} → ${to} is ${ok ? "allowed" : "refused"}`, () => {
        const r = shortReceipt(from === "none" ? undefined : from);
        if (ok) expect(setClaim(r, to, actor("finance"), AT)).toMatchObject({ claim: to, history: [{ at: AT, by: "finance" }] });
        else expect(() => setClaim(r, to, actor("finance"), AT)).toThrow();
      });
    }

  it("a role without invoice.match cannot change the claim from any state", () => {
    for (const role of ["warehouse", "qc", "store", "auditor", "designer"] as const)
      for (const from of [undefined, "claimed"] as const) expect(() => setClaim(shortReceipt(from), from ? "settled" : "claimed", actor(role), AT), role).toThrow(/Only finance/);
  });

  it("the history line reads in words", () => {
    expect(setClaim(shortReceipt(), "claimed", actor("founder"), AT).history[0].text).toBe("Carrier claim: claimed");
    expect(setClaim(shortReceipt("claimed"), "written-off", actor("sourcing"), AT).history[0].text).toBe("Carrier claim: written off");
  });
});
