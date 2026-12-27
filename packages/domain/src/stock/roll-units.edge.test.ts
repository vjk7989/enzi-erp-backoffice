// E40.2 edges: a roll bought in one unit and kept in another reads, issues and comes back in the unit it is kept in.
// By hand, at 4.6 m a kilo: 100 m = 21.7391.. -> 21.739 kg.
import { describe, expect, it } from "vitest";
import type { Actor, PurchaseOrder } from "../procurement/purchase-order";
import { withStockQty, type Receipt, type ReceiptLine } from "../procurement/receipt";
import { issueMovements } from "../procurement/work-order";
import { bringBack } from "../production/leftover";
import type { Movement, NewMovement } from "./ledger";
import { receiptMovements } from "./receipt-stock";
import { recordRollCheck, rollDecision, rollIssueProblem, rollRows, type RollRow } from "./roll";

const AT = "2026-12-10T00:00:00.000Z";
const R1 = "GRN-000020-01";
const QC: Actor = { id: "u-qc", name: "Meera", role: "qc" };
const jersey = { id: "mat-jer", name: "Jersey", kind: "fabric" as const, uom: "kg" as const, mPerKg: 4.6 };
const twill = { id: "mat-twl", name: "Twill", kind: "fabric" as const, uom: "m" as const, mPerKg: 4 };
const materials = [jersey, twill];

const line = (materialId: string, uom: ReceiptLine["uom"], ...rolls: number[]): ReceiptLine => ({
  poLineId: `pl-${materialId}`,
  materialId,
  uom,
  qty: rolls.reduce((t, n) => t + n, 0),
  qc: "awaiting-inspection",
  rolls: rolls.map((qty) => ({ qty, dyeLot: "DL-118" })),
});
const receipt = (lines: ReceiptLine[]): Receipt => ({
  id: "rcp-20", createdAt: "t", updatedAt: "t", number: "GRN-000020", status: "posted", poId: "po-218", locationId: "loc-bhiwandi",
  receivedOn: "2026-12-10", receivedBy: "x", notes: "", lines, history: [],
});
/** As posting does it: the converted figures are kept on the lines. */
const converted = (...lines: ReceiptLine[]) => {
  const r = withStockQty(lines, materials);
  if (!r.ok) throw new Error(r.error);
  return receipt(r.patch);
};
let seq = 0;
const ledgerOf = (...moves: NewMovement[]): Movement[] => moves.map((m) => ({ ...m, id: `m${seq++}`, createdAt: "t", updatedAt: "t" }));
const post = (r: Receipt) => ledgerOf(...receiptMovements(r, "co-in", materials, "Rajesh", AT));
const rowsOf = (r: Receipt, ledger: Movement[]) => rollRows({ receipts: [r], ledger, pos: [] });
const figures = (r: RollRow) => ({ received: r.received, uom: r.uom, left: r.left, measured: r.measured });

const po = { id: "po-222", companyId: "co-in" } as PurchaseOrder;
const issue = (qty: number) => ledgerOf(...issueMovements(po, [{ materialId: "mat-jer", qty, lotId: R1 }], "loc-bhiwandi", "loc-factory", "Rajesh", AT));
const back = (qty: number) => {
  const r = bringBack(
    { factoryId: "sup-f", locationId: "loc-factory", materialId: "mat-jer", lotId: R1, ownerId: "co-in", onHand: qty, held: 0, free: qty, heldFor: [] },
    { qty, toLocationId: "loc-bhiwandi" },
    { user: { id: "u-f", name: "Founder", role: "founder" }, at: AT } as Parameters<typeof bringBack>[2],
    [{ id: "loc-factory", kind: "factory", country: "IN" }, { id: "loc-bhiwandi", kind: "warehouse", country: "IN" }] as Parameters<typeof bringBack>[3],
  );
  if (!r.ok) throw new Error(r.error);
  return ledgerOf(...r.patch);
};
/** One 100 m roll of jersey, passed. */
const readyRoll = () => {
  const r = converted(line("mat-jer", "m", 100));
  const posted = post(r);
  return { r, ledger: [...posted, ...ledgerOf(...rollDecision(rowsOf(r, posted)[0]!, "ready", QC, AT, posted))] };
};

describe("received, unit and measured", () => {
  it("converts each way, line by line, and leaves a line in the material's own unit alone", () => {
    // 25 kg of a cloth kept in metres, at 4 m a kilo, is 100 m
    const r = converted(line("mat-jer", "m", 100, 50), line("mat-twl", "kg", 25), line("mat-jer", "kg", 20));
    expect(rowsOf(r, post(r)).map(figures)).toEqual([
      { received: 21.739, uom: "kg", left: 21.739, measured: { qty: 100, uom: "m" } },
      { received: 10.87, uom: "kg", left: 10.87, measured: { qty: 50, uom: "m" } },
      { received: 100, uom: "m", left: 100, measured: { qty: 25, uom: "kg" } },
      { received: 20, uom: "kg", left: 20, measured: undefined },
    ]);
  });

  it("an old receipt without a stock figure keeps its metres, as its ledger rows do (R5)", () => {
    const r = receipt([line("mat-jer", "m", 100)]);
    const [row] = rowsOf(r, post(r));
    expect(figures(row!)).toEqual({ received: 100, uom: "m", left: 100, measured: undefined });
    expect(row).not.toHaveProperty("measured");
  });
});

describe("issue and leftover return", () => {
  it("left goes down with an issue and up with a return, in kilos, while received stays", () => {
    const { r, ledger } = readyRoll();
    const issued = [...ledger, ...issue(15)];
    expect(rowsOf(r, issued).map(figures)).toEqual([{ received: 21.739, uom: "kg", left: 6.739, measured: { qty: 100, uom: "m" } }]);
    const part = [...issued, ...back(5)];
    expect(rowsOf(r, part)[0]).toMatchObject({ received: 21.739, uom: "kg", left: 11.739, state: "ready" });
    expect(rowsOf(r, [...part, ...back(10)])[0]).toMatchObject({ received: 21.739, left: 21.739 });
  });

  it("gives all 21.739 kg and is then used up; a thousandth more is refused in kg", () => {
    const { r, ledger } = readyRoll();
    const [row] = rowsOf(r, ledger);
    expect(rollIssueProblem(row, R1, 21.739)).toBeNull();
    expect(rollIssueProblem(row, R1, 21.74)).toBe(`Roll ${R1} has 21.739 kg left; issue at most that.`);
    expect(rollIssueProblem(row, R1, 100)).toBe(`Roll ${R1} has 21.739 kg left; issue at most that.`);
    expect(rowsOf(r, [...ledger, ...issue(21.739)])[0]).toMatchObject({ state: "used-up", left: 0, received: 21.739 });
  });
});

describe("fabric score", () => {
  it("is the same for a converted roll and an old one, and saving it keeps the kilos", () => {
    // 72 points on 100 m x 1.5 m = 150 m2: 48 per 100 m2
    const input = { points: 72, lengthM: 100, widthCm: 150 };
    const check = (r: Receipt) => recordRollCheck(r, R1, input, QC, AT, post(r));
    const kept = converted(line("mat-jer", "m", 100));
    expect(check(kept)[0]!.rolls![0]).toMatchObject({ qty: 100, stockQty: 21.739, check: { lengthM: 100, score: 48 } });
    expect(check(kept)[0]!.stock).toEqual({ qty: 21.739, uom: "kg" });
    expect(check(receipt([line("mat-jer", "m", 100)]))[0]!.rolls![0]!.check!.score).toBe(48);
  });
});
