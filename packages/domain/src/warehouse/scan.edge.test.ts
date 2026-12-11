import { describe, expect, it } from "vitest";
import { applyScan, classify, type ScanRow } from "./scan";

const skus = [
  { id: "sku-a-s", code: "ENZ-SS27-A-S" },
  { id: "sku-clash", code: "A-01-03" }, // a SKU code that equals a bin code
];
const bins = [{ code: "A-01-03" }, { code: "B-02-01" }];

describe("classify edges (AC1)", () => {
  it.each([
    ["\tENZ-SS27-A-S\n", "sku"],
    ["\r\n  enz-ss27-a-s  \t", "sku"],
    ["Enz-Ss27-a-S", "sku"],
    ["SKU-A-S", "sku"], // matches by id, case-insensitive
    ["  sku-a-s\n", "sku"],
    ["b-02-01", "bin"],
    ["\tB-02-01 ", "bin"],
    ["Tr-123456-c1", "carton"],
    ["\nTR-000012-C99\t", "carton"],
    ["shp-123456", "shipment"],
    ["  Shp-000001\n", "shipment"],
  ])("%j -> %s", (code, kind) => expect(classify(code, skus, bins)).toBe(kind));

  it.each([
    "TR-12345-C1", // 5 digits
    "TR-1234567-C1", // 7 digits
    "TR-000012-C", // no carton number
    "TR-000012C1", // missing dash
    "TR-000012-C1X",
    "XTR-000012-C1",
    "SHP-12345",
    "SHP-1234567",
    "SHP-00000A",
    "TR-000012 -C1", // inner whitespace is not trimmed away
  ])("look-alike %j is unknown", (code) => expect(classify(code, skus, bins)).toBe("unknown"));

  it("empty, blank and whitespace-only input is unknown", () => {
    for (const c of ["", " ", "\t", "\n", " \t\r\n "]) expect(classify(c, skus, bins)).toBe("unknown");
  });

  it("empty lists give unknown for anything that is not a carton/shipment pattern", () => {
    expect(classify("ENZ-SS27-A-S", [], [])).toBe("unknown");
    expect(classify("TR-000001-C1", [], [])).toBe("carton");
    expect(classify("SHP-000001", [], [])).toBe("shipment");
  });

  it("precedence: a code that is both a SKU code and a bin code is a sku", () => {
    expect(classify("a-01-03", skus, bins)).toBe("sku");
    expect(classify("A-01-03", [skus[0]!], bins)).toBe("bin");
  });

  it("precedence: carton/shipment patterns win over a SKU or bin with the same code", () => {
    const tricky = [{ id: "x", code: "TR-000001-C1" }, { id: "SHP-000002", code: "y" }];
    expect(classify("tr-000001-c1", tricky, [{ code: "TR-000001-C1" }])).toBe("carton");
    expect(classify("shp-000002", tricky, [])).toBe("shipment");
  });

  it("a SKU stored with stray whitespace/case still matches", () => {
    expect(classify("enz-x", [{ id: "i", code: "  ENZ-X " }], [])).toBe("sku");
    expect(classify("a-09", [], [{ code: " A-09\t" }])).toBe("bin");
  });
});

describe("applyScan edges (AC2)", () => {
  const row = (over: Partial<ScanRow> = {}): ScanRow => ({ skuId: "sku-a", skuCode: "ENZ-A", qty: 2, scanned: 0, ...over });

  it("matches the row by id, trimmed and case-insensitive", () => {
    const r = applyScan([row()], "\t sku-A \n");
    expect(r.ok).toBe(true);
    expect(r.rows[0]!.scanned).toBe(1);
  });

  it("the last unit completes the row; an over-scan is refused and counts stay", () => {
    const rows = [row({ qty: 3, scanned: 2 })];
    const last = applyScan(rows, "ENZ-A");
    expect(last).toEqual({ ok: true, rows: [row({ qty: 3, scanned: 3 })] });
    const over = applyScan(last.rows, "ENZ-A");
    expect(over).toEqual({ ok: false, error: "Already complete", rows: last.rows });
    expect(last.rows[0]!.scanned).toBe(3);
  });

  it("an over-scanned row (scanned > qty) is still refused, not incremented", () => {
    const r = applyScan([row({ qty: 1, scanned: 5 })], "ENZ-A");
    expect(r).toMatchObject({ ok: false, error: "Already complete" });
    expect(r.rows[0]!.scanned).toBe(5);
  });

  it("a zero-qty row is already complete", () => {
    expect(applyScan([row({ qty: 0, scanned: 0 })], "ENZ-A")).toMatchObject({ ok: false, error: "Already complete" });
  });

  it("empty or blank code is a wrong item and nothing changes", () => {
    const rows = [row()];
    for (const c of ["", "  ", "\n"]) {
      const r = applyScan(rows, c);
      expect(r).toEqual({ ok: false, error: "Wrong item", rows });
    }
  });

  it("empty rows: any code is a wrong item", () => {
    expect(applyScan([], "ENZ-A")).toEqual({ ok: false, error: "Wrong item", rows: [] });
  });

  it("only the matched row changes; others keep identity", () => {
    const other = row({ skuId: "sku-b", skuCode: "ENZ-B" });
    const r = applyScan([other, row()], "ENZ-A");
    expect(r.rows[0]).toBe(other);
    expect(r.rows[1]!.scanned).toBe(1);
  });

  it("is pure: frozen inputs work and the returned array is new on success and error", () => {
    const rows = Object.freeze([Object.freeze(row({ qty: 1 }))]) as readonly ScanRow[];
    const ok = applyScan(rows, "ENZ-A");
    expect(ok.rows).not.toBe(rows);
    expect(rows[0]!.scanned).toBe(0);
    const bad = applyScan(rows, "ENZ-Z");
    expect(bad.rows).not.toBe(rows);
    expect(bad.rows).toEqual(rows);
  });

  it("duplicate rows for one SKU: the first row with room takes the scan", () => {
    const rows = [row({ qty: 1, scanned: 0 }), row({ qty: 1, scanned: 0 })];
    const a = applyScan(rows, "ENZ-A");
    expect(a.ok).toBe(true);
    expect(a.rows.map((r) => r.scanned)).toEqual([1, 0]);
  });

  it("duplicate rows for one SKU: once the first is full, the next scan fills the second", () => {
    const rows = [row({ qty: 1, scanned: 1 }), row({ qty: 1, scanned: 0 })];
    const b = applyScan(rows, "ENZ-A");
    expect(b.ok).toBe(true);
    expect(b.rows.map((r) => r.scanned)).toEqual([1, 1]);
  });
});
