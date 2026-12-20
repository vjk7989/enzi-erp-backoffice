// E13.7 edges (epic E13 R9, D7/FQ9, ADR-182): the packing-list parser, the carton scan and the counted lines.
import { describe, expect, it } from "vitest";

import type { PurchaseOrder } from "../procurement/purchase-order";
import { countedFrom, parsePackingList, scanCarton, type PackedCarton } from "./packing-list";

const arrival = { number: "ARR-000002", cartons: 10 };
const line = { id: "l1", materialId: "mat-twl-sage", qty: 500, uom: "m", receivedQty: 0, rate: 430, taxPct: 5, tolerancePct: 3, dueDate: "2026-12-30", invoicedQty: 0 };
const po = { number: "PO-IN-000213", lines: [line] } as unknown as Pick<PurchaseOrder, "number" | "lines">;
const withLines = (...lines: object[]) => ({ ...po, lines }) as unknown as typeof po;
const materials = [
  { id: "mat-twl-sage", code: "FAB-TWL-SAG", kind: "fabric" },
  { id: "mat-zip", code: "TRM-ZIP", kind: "trim" },
  { id: "mat-tee", code: "GAR-TEE", kind: "garment" },
];
const id = (i: number) => `R-${String(i + 1).padStart(2, "0")}`;
const rows = (n: number, qty: number | string = 50, code = "FAB-TWL-SAG") => Array.from({ length: n }, (_, i) => `${id(i)}, ${code}, ${qty}`);
const parse = (text: string, a = arrival, p = po) => parsePackingList(text, a, p, materials);
const err = (text: string, a = arrival, p = po) => {
  const r = parse(text, a, p);
  if (r.ok) throw new Error("expected a refusal");
  return r.error;
};
const FORMAT = (n: number) => `Line ${n}: write it as carton, item code, quantity.`;

describe("parsePackingList edges", () => {
  it("only whitespace and tabs counts as nothing pasted", () => {
    expect(err("\t \r\n   \n\t")).toBe("Paste at least one carton: carton, item code, quantity.");
  });

  it("CRLF text, tabs and extra spaces around the commas still save; the carton keeps its typed case", () => {
    const text = rows(9).join("\r\n") + "\r\n\t r-10 ,\tfab-twl-sag ,  50\t";
    const r = parse(text);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.list.at(-1)).toEqual({ carton: "r-10", poLineId: "l1", qty: 50 });
  });

  it("a semicolon or tab separator is refused with the format sentence (the doc allows commas only)", () => {
    expect(err("R-01; FAB-TWL-SAG; 50")).toBe(FORMAT(1));
    expect(err("R-01\tFAB-TWL-SAG\t50")).toBe(FORMAT(1));
    expect(err("R-01, FAB-TWL-SAG, 50, extra")).toBe(FORMAT(1));
  });

  it("the line number is the line in the pasted text, blank lines included", () => {
    expect(err(`${rows(1)[0]}\n\n\nR-02, NOPE-123, 5`)).toBe("Line 4: NOPE-123 is not on PO-IN-000213.");
  });

  it("a code known as a material but not on the order, and a code nobody knows, are both 'not on the PO'", () => {
    expect(err("R-01, TRM-ZIP, 5")).toBe("Line 1: TRM-ZIP is not on PO-IN-000213.");
    expect(err("R-01, XYZ-000, 5")).toBe("Line 1: XYZ-000 is not on PO-IN-000213.");
  });

  it("a garment code is refused even on its own order line, written as typed (FQ9)", () => {
    const p = withLines(line, { ...line, id: "l2", materialId: "mat-tee", uom: "pcs" });
    expect(err("R-01, gar-tee, 5", arrival, p)).toBe("Line 1: gar-tee is a garment; count garments by size on the handheld.");
  });

  it("zero, negative and non-number quantities", () => {
    expect(err("R-01, FAB-TWL-SAG, 0")).toBe("Line 1: the quantity must be above zero.");
    expect(err("R-01, FAB-TWL-SAG, -0.01")).toBe("Line 1: the quantity must be above zero.");
    expect(err("R-01, FAB-TWL-SAG, Infinity")).toBe(FORMAT(1));
    expect(err("R-01, FAB-TWL-SAG, 5 m")).toBe(FORMAT(1));
  });

  it("decimal metres save and sum without float drift", () => {
    const r = parse([...rows(9, 49.9), "R-10, FAB-TWL-SAG, 50.1"].join("\n"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.list.reduce((s, c) => s + c.qty, 0)).toBeCloseTo(499.2, 6);
  });

  it("a duplicate carton differing only in case or spaces names the second spelling", () => {
    expect(err(`${rows(1)[0]}\n  r-01  , FAB-TWL-SAG, 50`)).toBe("Line 2: carton r-01 is listed twice.");
  });

  it("boundary: exactly what is still to come saves; 0.01 m more is refused", () => {
    expect(parse(rows(10).join("\n")).ok).toBe(true);
    expect(err([...rows(9), "R-10, FAB-TWL-SAG, 50.01"].join("\n"))).toBe(
      "FAB-TWL-SAG: the packing list has 500.01 m, but only 500 are still to come on PO-IN-000213.",
    );
  });

  it("what is still to come ignores the receiving tolerance and leaves out received and cancelled quantity", () => {
    const p = withLines({ ...line, receivedQty: 50, cancelledQty: 50 });
    expect(err(rows(10, 45).join("\n"), arrival, p)).toBe("FAB-TWL-SAG: the packing list has 450 m, but only 400 are still to come on PO-IN-000213.");
    expect(parse(rows(10, 40).join("\n"), arrival, p).ok).toBe(true);
  });

  it("the over-quantity sentence uses the master code, and only for the line that is over", () => {
    const p = withLines(line, { ...line, id: "l2", materialId: "mat-zip", qty: 100, uom: "pcs" });
    const text = [...rows(8, 50, "fab-twl-sag"), "R-09, trm-zip, 60", "R-10, trm-zip, 41"].join("\n");
    expect(err(text, arrival, p)).toBe("TRM-ZIP: the packing list has 101 pcs, but only 100 are still to come on PO-IN-000213.");
  });

  it("the carton count is checked before the over-quantity (accepted deviation)", () => {
    expect(err(rows(9, 60).join("\n"))).toBe("The packing list has 9 cartons; ARR-000002 says 10.");
  });
});

describe("scanCarton and countedFrom edges", () => {
  const list: PackedCarton[] = [
    { carton: "R-01", poLineId: "l1", qty: 0.1 },
    { carton: "R-02", poLineId: "l1", qty: 0.2 },
    { carton: "Box-A", poLineId: "l2", qty: 7 },
    { carton: "Box-B", poLineId: "l2", qty: 3 },
  ];

  it("an empty or blank scan is refused as not on the list", () => {
    expect(scanCarton(list, [], "   ", "ARR-000002").ok).toBe(false);
  });

  it("an unknown carton names the trimmed code and the arrival", () => {
    expect(scanCarton(list, [], "\tR-99  ", "ARR-000007")).toEqual({ ok: false, error: "Carton R-99 is not on the packing list of ARR-000007." });
  });

  it("a carton scanned twice in another case is refused and named as listed", () => {
    expect(scanCarton(list, ["box-a"], " BOX-A ", "ARR-000002")).toEqual({ ok: false, error: "Carton Box-A is already scanned." });
  });

  it("an empty list refuses every scan", () => {
    expect(scanCarton([], [], "R-01", "ARR-000002")).toEqual({ ok: false, error: "Carton R-01 is not on the packing list of ARR-000002." });
  });

  it("countedFrom sums per PO line, case-insensitively, rounds to 2 places and skips unscanned and unknown codes", () => {
    expect(countedFrom(list, ["r-01", "R-02", "Box-B", "R-99"])).toEqual([
      { poLineId: "l1", good: 0.3, damaged: 0 },
      { poLineId: "l2", good: 3, damaged: 0 },
    ]);
  });
});
