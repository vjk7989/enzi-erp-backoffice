import { describe, expect, it } from "vitest";
import { allocate } from "../finance/landed-cost";
import { receiptRolls } from "../stock/roll";
import { withStockQty, type ReceiptLine } from "./receipt";

const jersey = { id: "m1", name: "Ember", kind: "fabric", uom: "kg", mPerKg: 4.6 } as const;
const line = (p: Partial<ReceiptLine> = {}): ReceiptLine => ({ poLineId: "l1", materialId: "m1", uom: "m", qty: 1080, qc: "passed", ...p });

describe("withStockQty", () => {
  it("converts a line, and rolls add up to the line", () => {
    expect(withStockQty([line()], [jersey])).toMatchObject({ ok: true, patch: [{ qty: 1080, uom: "m", stock: { qty: 234.783, uom: "kg" } }] });
    const rolls = [1, 2, 3].map(() => ({ qty: 100, dyeLot: "A" }));
    const out = withStockQty([line({ qty: 300, rolls })], [jersey]);
    if (!out.ok) throw new Error(out.error);
    expect(out.patch[0]!.stock).toEqual({ qty: 65.217, uom: "kg" });
    expect(receiptRolls({ id: "r", lines: out.patch }).map((r) => [r.qty, r.uom, r.stockQty, r.stockUom])).toEqual(Array(3).fill([100, "m", 21.739, "kg"]));
  });

  it("leaves a line in the material's unit as it is", () => {
    const same = line({ uom: "kg" });
    expect(withStockQty([same], [jersey])).toEqual({ ok: true, patch: [same] });
  });

  it.each([
    [{}, { ...jersey, mPerKg: undefined }, "Ember is kept in kg. Add its metres in one kilo on the material before you receive it in m."],
    [{ uom: "roll" }, jersey, "Ember is kept in kg. Add its metres in one roll on the material before you receive it in roll."],
    [{ uom: "pcs" }, jersey, "Ember is kept in kg and cannot be received in pcs."],
    [{ qty: 0.001 }, jersey, "0.001 m of Ember is too little to count in kg."],
  ] as const)("refuses %o", (p, m, error) => {
    expect(withStockQty([line(p)], [m])).toEqual({ ok: false, error });
  });
});

describe("allocate on converted quantities", () => {
  it("splits by thousandths", () => {
    const out = allocate(
      [{ lineId: "l1", valueMinor: 100, skus: [{ skuId: "m1", qty: 234.783 }] }],
      [{ kind: "duty", amount: 101, currency: "INR", payerCompanyId: "co-in" }],
    );
    expect(out.ok && out.patch.lines[0]!.skus[0]!.shares[0]!.amount).toBe(101);
  });
});
