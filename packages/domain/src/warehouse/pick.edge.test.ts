import { describe, expect, it } from "vitest";
import { PickShortSchema, pickPath, transferPickRows } from "./pick";

type State = "on-the-way" | "awaiting-inspection" | "ready" | "reserved" | "held" | "rejected" | "rework";
const mv = (
  skuId: string,
  qty: number,
  binId?: string,
  over: { state?: State; ownerId?: string; locationId?: string; lotId?: string } = {},
) => ({
  skuId,
  locationId: over.locationId ?? "loc-w",
  ...(binId ? { binId } : {}),
  ...(over.lotId ? { lotId: over.lotId } : {}),
  state: over.state ?? "ready",
  ownerId: over.ownerId ?? "co-1",
  qty,
});
const keys = (rows: { binId?: string; zone?: string }[]) => rows.map((r) => `${r.zone ?? ""}:${r.binId ?? ""}`);

describe("pickPath edges (AC3)", () => {
  it("empty input gives a new empty array", () => {
    const input: { binId?: string }[] = [];
    const out = pickPath(input);
    expect(out).toEqual([]);
    expect(out).not.toBe(input);
  });

  it("does not mutate the input", () => {
    const input = Object.freeze([{ binId: "B-01" }, { binId: "A-01" }]);
    const out = pickPath(input);
    expect(keys(out)).toEqual([":A-01", ":B-01"]);
    expect(keys([...input])).toEqual([":B-01", ":A-01"]);
  });

  it("mixed zones group first, then rack, then bin", () => {
    const out = pickPath([
      { binId: "A-01-01", zone: "Z2" },
      { binId: "C-01-01", zone: "Z1" },
      { binId: "B-01-01", zone: "Z1" },
      { binId: "A-01-01", zone: "Z1" },
    ]);
    expect(keys(out)).toEqual(["Z1:A-01-01", "Z1:B-01-01", "Z1:C-01-01", "Z2:A-01-01"]);
  });

  it("zone compare is numeric and case-insensitive", () => {
    const out = pickPath([{ binId: "A-1", zone: "z10" }, { binId: "A-1", zone: "Z9" }, { binId: "A-1", zone: "z2" }]);
    expect(out.map((r) => r.zone)).toEqual(["z2", "Z9", "z10"]);
  });

  it("binned rows with no zone come before zoned rows (empty zone sorts first)", () => {
    const out = pickPath([{ binId: "A-01", zone: "Z1" }, { binId: "B-01" }, {}]);
    expect(keys(out)).toEqual([":B-01", "Z1:A-01", ":"]);
  });

  it("numeric ordering across 9 -> 10 and 99 -> 100 in bin and rack", () => {
    const out = pickPath([{ binId: "A-100" }, { binId: "A-10" }, { binId: "A-99" }, { binId: "A-9" }, { binId: "A-2" }]);
    expect(keys(out).map((k) => k.slice(1))).toEqual(["A-2", "A-9", "A-10", "A-99", "A-100"]);
    const racks = pickPath([{ binId: "R100-1" }, { binId: "R10-1" }, { binId: "R9-1" }, { binId: "R99-1" }]);
    expect(racks.map((r) => r.binId)).toEqual(["R9-1", "R10-1", "R99-1", "R100-1"]);
  });

  it("rack comes before the rest of the bin code (A-99 before AA-01)", () => {
    const out = pickPath([{ binId: "AA-01" }, { binId: "A-99" }]);
    expect(out.map((r) => r.binId)).toEqual(["A-99", "AA-01"]);
  });

  it("ties keep input order (stable), for equal bins and for many no-bin rows", () => {
    const out = pickPath([
      { binId: "A-01", tag: 1 },
      { tag: 2 },
      { binId: "a-01", tag: 3 },
      { tag: 4 },
      { binId: "A-01", tag: 5 },
      { binId: "", tag: 6 },
    ]);
    expect(out.map((r) => r.tag)).toEqual([1, 3, 5, 2, 4, 6]);
  });

  it("keeps extra fields on the rows", () => {
    const out = pickPath([{ binId: "B", qty: 2, skuId: "s" }]);
    expect(out[0]).toEqual({ binId: "B", qty: 2, skuId: "s" });
  });
});

describe("transferPickRows edges (AC4)", () => {
  const total = (rows: { qty: number }[]) => Math.round(rows.reduce((s, r) => s + r.qty, 0) * 1000) / 1000;

  it("excludes reserved, held, on-the-way, other states, other owners and other locations", () => {
    const ledger = [
      mv("s1", 2, "A-01"),
      mv("s1", 10, "A-01", { state: "reserved" }),
      mv("s1", 10, "A-02", { state: "held" }),
      mv("s1", 10, undefined, { state: "on-the-way" }),
      mv("s1", 10, "A-03", { state: "awaiting-inspection" }),
      mv("s1", 10, "A-03", { state: "rejected" }),
      mv("s1", 10, "A-03", { state: "rework" }),
      mv("s1", 10, "A-04", { ownerId: "co-2" }),
      mv("s1", 10, "A-05", { locationId: "loc-x" }),
      mv("s2", 10, "A-06"),
    ];
    const r = transferPickRows([{ skuId: "s1", qty: 5 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", qty: 2 }]);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 3 }]);
  });

  it("exact fill leaves nothing unfilled", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 5 }], [mv("s1", 3, "A-01"), mv("s1", 2)], "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", qty: 3 }, { skuId: "s1", qty: 2 }]);
    expect(r.unfilled).toEqual([]);
  });

  it("partial fill stops at the first bin that covers the line", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 2 }], [mv("s1", 3, "B-01"), mv("s1", 3, "A-01"), mv("s1", 5)], "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", qty: 2 }]);
    expect(r.unfilled).toEqual([]);
  });

  it("nothing available: empty ledger gives no rows and the whole line unfilled", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 4 }], [], "loc-w", "co-1");
    expect(r).toEqual({ rows: [], unfilled: [{ skuId: "s1", qty: 4 }] });
  });

  it("no lines gives empty result", () => {
    expect(transferPickRows([], [mv("s1", 3, "A-01")], "loc-w", "co-1")).toEqual({ rows: [], unfilled: [] });
  });

  it("a zero-qty line yields no row and is not unfilled", () => {
    expect(transferPickRows([{ skuId: "s1", qty: 0 }], [mv("s1", 3, "A-01")], "loc-w", "co-1")).toEqual({ rows: [], unfilled: [] });
  });

  it("stock moved out of a bin nets to zero and is not offered", () => {
    const ledger = [mv("s1", 5, "A-01"), mv("s1", -5, "A-01"), mv("s1", 5, "B-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 6 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "B-01", qty: 5 }]);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 1 }]);
  });

  it("a negative bin reduces the total that can be taken (capped at net ready)", () => {
    const ledger = [mv("s1", -2, "A-01"), mv("s1", 5, "B-01"), mv("s1", 1)];
    const r = transferPickRows([{ skuId: "s1", qty: 10 }], ledger, "loc-w", "co-1");
    expect(total(r.rows)).toBe(4);
    expect(r.rows.every((x) => x.qty > 0)).toBe(true);
    expect(r.rows.some((x) => x.binId === "A-01")).toBe(false);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 6 }]);
  });

  it("net ready total of zero or below gives nothing", () => {
    const ledger = [mv("s1", -5, "A-01"), mv("s1", 3, "B-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 2 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([]);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 2 }]);
  });

  it("lots in one bin give one row per lot", () => {
    const ledger = [mv("s1", 2, "A-01", { lotId: "L1" }), mv("s1", 3, "A-01", { lotId: "L2" }), mv("s1", 1, "A-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 6 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", lotId: "L1", qty: 2 }, { skuId: "s1", binId: "A-01", lotId: "L2", qty: 3 }, { skuId: "s1", binId: "A-01", qty: 1 }]);
  });

  it("a negative lot inside a bin is netted against its siblings", () => {
    const ledger = [mv("s1", 4, "A-01", { lotId: "L1" }), mv("s1", -1, "A-01", { lotId: "L2" })];
    const r = transferPickRows([{ skuId: "s1", qty: 9 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", lotId: "L1", qty: 3 }]);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 6 }]);
  });

  it("bins are taken in numeric path order (A-9 before A-10), receiving area last", () => {
    const ledger = [mv("s1", 1), mv("s1", 1, "A-10"), mv("s1", 1, "A-9"), mv("s1", 1, "A-100")];
    const r = transferPickRows([{ skuId: "s1", qty: 4 }], ledger, "loc-w", "co-1");
    expect(r.rows.map((x) => x.binId ?? "")).toEqual(["A-9", "A-10", "A-100", ""]);
  });

  it("fractional quantities are rounded to 3 decimals without residue", () => {
    const ledger = [mv("s1", 0.1, "A-01"), mv("s1", 0.2, "B-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 0.3 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01", qty: 0.1 }, { skuId: "s1", binId: "B-01", qty: 0.2 }]);
    expect(r.unfilled).toEqual([]);
  });

  it("rows of several SKUs come back in one path order", () => {
    const ledger = [mv("s1", 1, "B-01"), mv("s2", 1, "A-01"), mv("s2", 1)];
    const r = transferPickRows([{ skuId: "s1", qty: 1 }, { skuId: "s2", qty: 2 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s2", binId: "A-01", qty: 1 }, { skuId: "s1", binId: "B-01", qty: 1 }, { skuId: "s2", qty: 1 }]);
  });

  it("several lines for the same SKU never take more than is available in total", () => {
    const ledger = [mv("s1", 3, "A-01"), mv("s1", 3, "B-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 4 }, { skuId: "s1", qty: 4 }], ledger, "loc-w", "co-1");
    expect(total(r.rows)).toBe(6);
    expect(total(r.unfilled)).toBe(2);
    const perBin = new Map<string, number>();
    for (const x of r.rows) perBin.set(x.binId ?? "", (perBin.get(x.binId ?? "") ?? 0) + x.qty);
    expect(perBin.get("A-01")).toBeLessThanOrEqual(3);
    expect(perBin.get("B-01")).toBeLessThanOrEqual(3);
  });

  it("never mutates the ledger or the lines", () => {
    const ledger = [mv("s1", 3, "A-01", { lotId: "L1" }), mv("s1", 2, "A-01", { lotId: "L2" }), mv("s1", -1, "B-01"), mv("s1", 4)];
    const lines = [{ skuId: "s1", qty: 5 }, { skuId: "s1", qty: 2 }];
    const snapLedger = structuredClone(ledger);
    const snapLines = structuredClone(lines);
    for (const m of ledger) Object.freeze(m);
    for (const l of lines) Object.freeze(l);
    transferPickRows(Object.freeze(lines), Object.freeze(ledger), "loc-w", "co-1");
    expect(ledger).toEqual(snapLedger);
    expect(lines).toEqual(snapLines);
  });
});

describe("PickShortSchema edges (AC5)", () => {
  const ok = {
    id: "p1", at: "2026-01-01T00:00:00.000Z", by: "Rajesh", locationId: "loc-w", skuId: "s1", qty: 1,
    reason: "Not on shelf", refType: "transfer-batch", refId: "tb-1", createdAt: "x", updatedAt: "x",
  };
  const parses = (over: Record<string, unknown>) => PickShortSchema.safeParse({ ...ok, ...over }).success;

  it("accepts both ref types, with and without a bin", () => {
    expect(parses({ refType: "transfer-batch" })).toBe(true);
    expect(parses({ refType: "shipment", binId: "A-01" })).toBe(true);
  });

  it.each(["", " ", "\t", "\n  \r"])("refuses blank reason %j", (reason) => expect(parses({ reason })).toBe(false));

  it("trims the reason it stores", () => {
    const r = PickShortSchema.parse({ ...ok, reason: "  Damaged \n" });
    expect(r.reason).toBe("Damaged");
  });

  it("qty: 0, negative and fractional refused; whole positive accepted", () => {
    expect(parses({ qty: 0 })).toBe(false);
    expect(parses({ qty: -1 })).toBe(false);
    expect(parses({ qty: -0.5 })).toBe(false);
    expect(parses({ qty: 0.5 })).toBe(false);
    expect(parses({ qty: 1.5 })).toBe(false);
    expect(parses({ qty: 1 })).toBe(true);
    expect(parses({ qty: "1" })).toBe(false);
    expect(parses({ qty: Number.NaN })).toBe(false);
  });

  it.each(["order", "Transfer-Batch", "SHIPMENT", "", "transfer"])("refuses refType %j", (refType) => expect(parses({ refType })).toBe(false));

  it("refuses missing required fields and blank ids", () => {
    for (const k of ["at", "by", "locationId", "skuId", "qty", "reason", "refType", "refId"]) {
      const rest: Record<string, unknown> = { ...ok };
      delete rest[k];
      expect(PickShortSchema.safeParse(rest).success, k).toBe(false);
    }
    expect(parses({ refId: "" })).toBe(false);
    expect(parses({ skuId: "" })).toBe(false);
    expect(parses({ binId: "" })).toBe(false);
  });

  it("refuses a non-ISO timestamp", () => {
    expect(parses({ at: "2026-01-01" })).toBe(false);
    expect(parses({ at: "yesterday" })).toBe(false);
  });
});
