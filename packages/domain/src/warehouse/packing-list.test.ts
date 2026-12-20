import { describe, expect, it } from "vitest";

import type { PurchaseOrder } from "../procurement/purchase-order";
import { countedFrom, parsePackingList, scanCarton, type PackedCarton } from "./packing-list";

const arrival = { number: "ARR-000002", cartons: 10 };
const po = {
  number: "PO-IN-000213",
  lines: [{ id: "l1", materialId: "mat-twl-sage", qty: 500, uom: "m", receivedQty: 0, rate: 430, taxPct: 5, tolerancePct: 0, dueDate: "2026-12-30", invoicedQty: 0 }],
} as unknown as Pick<PurchaseOrder, "number" | "lines">;
const materials = [
  { id: "mat-twl-sage", code: "FAB-TWL-SAG", kind: "fabric" },
  { id: "mat-jer-sage", code: "FAB-JER-SAG", kind: "fabric" },
  { id: "mat-tee", code: "GAR-TEE", kind: "garment" },
];
const rows = (n: number, qty = 50, code = "FAB-TWL-SAG") => Array.from({ length: n }, (_, i) => `R-${String(i + 1).padStart(2, "0")}, ${code}, ${qty}`).join("\n");
const parse = (text: string, a = arrival, p = po) => parsePackingList(text, a, p, materials);
const err = (text: string, a = arrival, p = po) => {
  const r = parse(text, a, p);
  if (r.ok) throw new Error("expected a refusal");
  return r.error;
};

describe("parsePackingList", () => {
  it("saves R-01 to R-10 at 50 m, skipping blank lines and ignoring code case", () => {
    const r = parse(`${rows(10)}\n\n`.replace("FAB-TWL-SAG", "fab-twl-sag"));
    expect(r).toEqual({ ok: true, list: Array.from({ length: 10 }, (_, i) => ({ carton: `R-${String(i + 1).padStart(2, "0")}`, poLineId: "l1", qty: 50 })) });
  });
  it("nothing pasted", () => {
    expect(err("")).toBe("Paste at least one carton: carton, item code, quantity.");
    expect(err("  \n \n")).toBe("Paste at least one carton: carton, item code, quantity.");
  });
  it("a row that is not three parts, or whose quantity is not a number", () => {
    expect(err("R-01, FAB-TWL-SAG")).toBe("Line 1: write it as carton, item code, quantity.");
    expect(err(`${rows(1)}\nR-02, FAB-TWL-SAG, many`)).toBe("Line 2: write it as carton, item code, quantity.");
    expect(err("R-01, , 5")).toBe("Line 1: write it as carton, item code, quantity.");
  });
  it("a code that is not on the order", () => expect(err("R-01, FAB-JER-SAG, 50")).toBe("Line 1: FAB-JER-SAG is not on PO-IN-000213."));
  it("a garment code", () => {
    const withGarment = { ...po, lines: [...po.lines, { ...po.lines[0]!, id: "l2", materialId: "mat-tee" }] } as typeof po;
    expect(err("R-01, GAR-TEE, 5", arrival, withGarment)).toBe("Line 1: GAR-TEE is a garment; count garments by size on the handheld.");
  });
  it("quantity above zero", () => {
    expect(err("R-01, FAB-TWL-SAG, 0")).toBe("Line 1: the quantity must be above zero.");
    expect(err("R-01, FAB-TWL-SAG, -5")).toBe("Line 1: the quantity must be above zero.");
  });
  it("a carton listed twice, whatever its case", () => expect(err("R-01, FAB-TWL-SAG, 50\nr-01, FAB-TWL-SAG, 50")).toBe("Line 2: carton r-01 is listed twice."));
  it("more than is still to come", () => {
    expect(err(rows(10, 55))).toBe("FAB-TWL-SAG: the packing list has 550 m, but only 500 are still to come on PO-IN-000213.");
    const part = { ...po, lines: [{ ...po.lines[0]!, receivedQty: 450 }] } as typeof po;
    expect(err(rows(10, 50), arrival, part)).toBe("FAB-TWL-SAG: the packing list has 500 m, but only 50 are still to come on PO-IN-000213.");
  });
  it("the carton count must match the arrival", () => {
    expect(err(rows(11))).toBe("The packing list has 11 cartons; ARR-000002 says 10.");
    expect(err(rows(9))).toBe("The packing list has 9 cartons; ARR-000002 says 10.");
  });
});

describe("scanCarton and countedFrom", () => {
  const list: PackedCarton[] = Array.from({ length: 10 }, (_, i) => ({ carton: `R-${String(i + 1).padStart(2, "0")}`, poLineId: "l1", qty: 50 }));
  it("finds a carton whatever its case and spaces", () => expect(scanCarton(list, [], "  r-03 ", "ARR-000002")).toEqual({ ok: true, carton: "R-03" }));
  it("refuses an unknown carton and a second scan", () => {
    expect(scanCarton(list, [], "R-11", "ARR-000002")).toEqual({ ok: false, error: "Carton R-11 is not on the packing list of ARR-000002." });
    expect(scanCarton(list, ["R-03"], "r-03", "ARR-000002")).toEqual({ ok: false, error: "Carton R-03 is already scanned." });
  });
  it("counts the scanned cartons per order line, all good", () => {
    const scanned = list.slice(0, 9).map((c) => c.carton);
    expect(countedFrom(list, scanned)).toEqual([{ poLineId: "l1", good: 450, damaged: 0 }]);
    expect(countedFrom(list, [])).toEqual([]);
  });
});
