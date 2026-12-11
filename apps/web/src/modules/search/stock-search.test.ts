import type { Style } from "@enzi/domain/product/style";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { describe, expect, it } from "vitest";
import { searchAll, type SearchData } from "./search";

const style = { id: "sty-1", code: "pace-tee", season: "SS27", name: "Pace Tee", colours: [{ code: "ember", name: "Ember" }], sizes: ["S", "M"], cost: 100, status: "active" } as unknown as Style;
const tr = { id: "tr-1", number: "TR-000007", status: "dispatched" } as Transfer;
const d = { pos: [], suppliers: [], materials: [], requisitions: [], rfqs: [], samples: [], styles: [style], transfers: [tr] } as SearchData;
const founder = { role: "founder" } as const;

describe("search finds stock records", () => {
  it("styles by name or code, linking to the style view", () => {
    for (const q of ["pace", "PACE-TEE", "tee"]) expect(searchAll(d, q, founder).find((r) => r.group === "Styles")).toMatchObject({ label: "Pace Tee", href: "/stock/styles/view?id=sty-1" });
  });
  it("SKUs by display code or id, linking to the SKU page", () => {
    const byCode = searchAll(d, "enz-ss27-pace-tee-ember-m", founder);
    expect(byCode).toHaveLength(1);
    expect(byCode[0]).toMatchObject({ group: "SKUs", label: "ENZ-SS27-PACE-TEE-EMBER-M", href: "/stock/sku/view?id=sku-pace-tee-ember-m" });
    expect(searchAll(d, "sku-pace-tee-ember-s", founder)[0].href).toBe("/stock/sku/view?id=sku-pace-tee-ember-s");
  });
  it("transfers by TR number, case-insensitive, linking to the view", () => {
    expect(searchAll(d, "tr-000007", founder)[0]).toMatchObject({ group: "Transfers", label: "TR-000007", href: "/stock/transfers/view?id=tr-1" });
    expect(searchAll(d, "Tr-0000", founder)).toHaveLength(1);
  });
  it("finds nothing for text that matches nothing", () => {
    expect(searchAll(d, "zzz", founder)).toEqual([]);
  });
});

describe("search and roles", () => {
  it("a store manager, the auditor and the warehouse get stock hits; a designer without the Stock area gets none", () => {
    for (const role of ["store", "auditor", "warehouse"] as const) expect(searchAll(d, "TR-0000", { role }), role).toHaveLength(1);
    expect(searchAll(d, "TR-0000", { role: "designer" })).toEqual([]);
  });
  it("buying-only data stays hidden from roles without Buying", () => {
    const withSupplier = { ...d, suppliers: [{ id: "s1", name: "Pace Mills", country: "India", kind: "mill" }] } as unknown as SearchData;
    expect(searchAll(withSupplier, "pace", { role: "store" }).map((r) => r.group)).not.toContain("Suppliers");
  });
  it("nobody signed in gets nothing", () => {
    expect(searchAll(d, "pace", null)).toEqual([]);
  });
});
