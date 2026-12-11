import { describe, expect, it } from "vitest";
import { applyScan, classify, type ScanRow } from "./scan";

const skus = [{ id: "sku-a-s", code: "ENZ-SS27-A-S" }];
const bins = [{ code: "A-01-03" }];

describe("classify", () => {
  it.each([
    [" enz-ss27-a-s ", "sku"],
    ["a-01-03", "bin"],
    ["tr-000012-c3", "carton"],
    [" shp-000004", "shipment"],
    ["nope", "unknown"],
  ])("%s -> %s", (code, kind) => expect(classify(code, skus, bins)).toBe(kind));
});

describe("applyScan", () => {
  const rows: ScanRow[] = [{ skuId: "sku-a-s", skuCode: "ENZ-SS27-A-S", qty: 2, scanned: 1 }];
  it("adds one and leaves the input alone", () => {
    const r = applyScan(rows, "enz-ss27-a-s");
    expect(r).toEqual({ ok: true, rows: [{ ...rows[0]!, scanned: 2 }] });
    expect(rows[0]!.scanned).toBe(1);
  });
  it("refuses a wrong item and a full row", () => {
    expect(applyScan(rows, "ENZ-X")).toMatchObject({ ok: false, error: "Wrong item" });
    const full = applyScan(rows, "ENZ-SS27-A-S").rows;
    expect(applyScan(full, "ENZ-SS27-A-S")).toMatchObject({ ok: false, error: "Already complete", rows: full });
  });
});
