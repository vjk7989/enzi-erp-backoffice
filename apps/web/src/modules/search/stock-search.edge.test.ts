import type { Style } from "@enzi/domain/product/style";
import type { Transfer } from "@enzi/domain/stock/transfer";
import { describe, expect, it } from "vitest";
import { searchAll, type SearchData } from "./search";

const style = (o: Partial<Style> = {}) =>
  ({ id: "sty-1", code: "pace-tee", season: "SS27", name: "Pace Tee", colours: [{ code: "ember", name: "Ember" }], sizes: ["S", "M"], cost: 100, status: "active", ...o }) as unknown as Style;
const tr = (n: number, o: Partial<Transfer> = {}) => ({ id: `tr-${n}`, number: `TR-${String(n).padStart(6, "0")}`, status: "dispatched", ...o }) as Transfer;
const base = { pos: [], suppliers: [], materials: [], requisitions: [], rfqs: [], samples: [] };
const data = (o: Partial<SearchData> = {}) => ({ ...base, styles: [style()], transfers: [tr(7)], ...o }) as SearchData;
const founder = { role: "founder" } as const;
const groups = (q: string, d = data(), user: Parameters<typeof searchAll>[2] = founder) => searchAll(d, q, user).map((r) => r.group);

describe("empty and blank queries", () => {
  it.each(["", " ", "   ", "\t", "\n "])("%j finds nothing", (q) => {
    expect(searchAll(data(), q, founder)).toEqual([]);
  });
  it("surrounding spaces are trimmed", () => {
    expect(searchAll(data(), "  TR-000007  ", founder)[0]).toMatchObject({ group: "Transfers", label: "TR-000007" });
  });
});

describe("styles", () => {
  it("accent-folded both ways", () => {
    const d = data({ styles: [style({ name: "Café Tee", code: "cafe-tee" })] });
    expect(searchAll(d, "cafe", founder).find((r) => r.group === "Styles")?.label).toBe("Café Tee");
    expect(searchAll(d, "CAFÉ", founder).find((r) => r.group === "Styles")?.label).toBe("Café Tee");
    expect(searchAll(data(), "pâce", founder).find((r) => r.group === "Styles")?.label).toBe("Pace Tee");
  });
  it("a discontinued style is still found (search covers every record)", () => {
    expect(groups("pace tee", data({ styles: [style({ status: "discontinued" })] }))).toContain("Styles");
  });
  it("no styles or transfers in the data is fine", () => {
    expect(searchAll({ ...base } as SearchData, "pace", founder)).toEqual([]);
  });
});

describe("SKUs", () => {
  it("a partial display code finds every SKU that contains it", () => {
    const skus = searchAll(data(), "ENZ-SS27-PACE", founder).filter((r) => r.group === "SKUs");
    expect(skus.map((r) => r.label)).toEqual(["ENZ-SS27-PACE-TEE-EMBER-S", "ENZ-SS27-PACE-TEE-EMBER-M"]);
  });
  it("lower case display code, and a mid-code fragment", () => {
    expect(searchAll(data(), "tee-ember-m", founder).filter((r) => r.group === "SKUs").map((r) => r.label)).toEqual(["ENZ-SS27-PACE-TEE-EMBER-M"]);
  });
  it("a SKU id with hyphens links to skuHref with the id", () => {
    const r = searchAll(data(), "sku-pace-tee-ember-m", founder);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ group: "SKUs", href: "/stock/sku/view?id=sku-pace-tee-ember-m", sub: "Pace Tee · Ember · M" });
  });
  it("at most five SKUs are listed", () => {
    const d = data({ styles: [style({ sizes: ["XS", "S", "M", "L", "XL", "XXL"], colours: [{ code: "ember", name: "Ember", swatch: "#000" }, { code: "bone", name: "Bone", swatch: "#fff" }] })] });
    expect(groups("enz-ss27", d).filter((g) => g === "SKUs")).toHaveLength(5);
  });
});

describe("transfers", () => {
  const d = data({ transfers: [tr(7), tr(70), tr(12)] });
  it("the full TR number finds exactly that transfer", () => {
    expect(searchAll(d, "TR-000007", founder).map((r) => r.label)).toEqual(["TR-000007"]);
  });
  it("leading zeros: '000007' finds it, and the bare digits find every number that contains them", () => {
    expect(searchAll(d, "000007", founder).map((r) => r.label)).toEqual(["TR-000007"]);
    expect(searchAll(d, "7", founder).filter((r) => r.group === "Transfers").map((r) => r.label)).toEqual(["TR-000070", "TR-000007"]);
  });
  it("newest number first", () => {
    expect(searchAll(d, "tr-", founder).map((r) => r.label)).toEqual(["TR-000070", "TR-000012", "TR-000007"]);
  });
  it("links to the transfer view by id", () => {
    expect(searchAll(d, "tr-000012", founder)[0].href).toBe("/stock/transfers/view?id=tr-12");
  });
  it("a TR number that does not exist finds nothing", () => {
    expect(searchAll(d, "TR-999999", founder)).toEqual([]);
  });
});

describe("a query that matches in several groups", () => {
  it("'pace' hits Styles, SKUs and a Buying supplier for the founder, Buying groups first", () => {
    const d = data({ suppliers: [{ id: "s1", name: "Pace Mills", country: "India", kind: "mill" }] as unknown as SearchData["suppliers"] });
    const g = groups("pace", d);
    expect(new Set(g)).toEqual(new Set(["Suppliers", "Styles", "SKUs"]));
    expect(g.indexOf("Suppliers")).toBeLessThan(g.indexOf("Styles"));
  });
  it("one style whose name is in the code shows once in Styles and once per SKU", () => {
    const r = searchAll(data(), "pace-tee", founder);
    expect(r.filter((x) => x.group === "Styles")).toHaveLength(1);
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
  });
});

describe("visibility by area", () => {
  const d = data({ suppliers: [{ id: "s1", name: "Pace Mills", country: "India", kind: "mill" }] as unknown as SearchData["suppliers"] });
  it("a store user gets stock hits and no Buying hits", () => {
    const g = groups("pace", d, { role: "store" });
    expect(g).toContain("Styles");
    expect(g).toContain("SKUs");
    expect(g).not.toContain("Suppliers");
  });
  it("a designer gets Buying hits and no stock hits", () => {
    const g = groups("pace", d, { role: "designer" });
    expect(g).toContain("Suppliers");
    expect(g).not.toContain("Styles");
    expect(g).not.toContain("SKUs");
    expect(groups("TR-000007", d, { role: "designer" })).toEqual([]);
  });
  it("the auditor gets both", () => {
    expect(new Set(groups("pace", d, { role: "auditor" }))).toEqual(new Set(["Suppliers", "Styles", "SKUs"]));
  });
  it("an inactive user and nobody signed in get nothing", () => {
    expect(searchAll(d, "pace", { role: "founder", status: "inactive" })).toEqual([]);
    expect(searchAll(d, "pace", undefined)).toEqual([]);
  });
});
