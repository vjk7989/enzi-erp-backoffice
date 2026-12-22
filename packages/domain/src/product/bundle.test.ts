import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import { bundleAvailable, bundleProblems, bundleSplit, type Bundle, type BundleDraft } from "./bundle";
import type { Style } from "./style";

const style = (code: string, mrp: number, colours: [string, string][], status: Style["status"] = "active"): Style => ({
  id: `sty-${code}`,
  createdAt: "",
  updatedAt: "",
  code,
  name: code.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" "),
  category: "tops",
  gender: "unisex",
  season: "SS27",
  colours: colours.map(([c, name]) => ({ code: c, name, swatch: c })),
  sizes: ["M", "L"],
  mrp,
  cost: 100,
  hsn: "6109",
  status,
});

const styles = [
  style("pace-tee", 2499, [["ember", "Ember"], ["bone", "Bone"], ["charcoal", "Charcoal"]]),
  style("flex-jogger", 3299, [["sage", "Sage"], ["charcoal", "Charcoal"]]),
  style("classic-tee", 2199, [["bone", "Bone"]], "discontinued"),
];
const EMBER = "sku-pace-tee-ember-m";
const BONE = "sku-pace-tee-bone-m";
const CHARCOAL = "sku-pace-tee-charcoal-m";
const SAGE = "sku-flex-jogger-sage-m";

const draft: BundleDraft = { code: "BND-SET-A", name: "Set A", price: 4999, skuIds: [EMBER, SAGE], status: "active" };
const existing: Bundle = { ...draft, id: "bnd-run-kit", code: "BND-RUN-KIT", createdAt: "", updatedAt: "" };
const problems = (patch: Partial<BundleDraft>) => bundleProblems({ ...draft, ...patch }, { styles, bundles: [existing] });
const PRICE = "Enter a bundle price above ₹0 in rupees and paise.";

describe("bundleProblems", () => {
  it("accepts a good draft, a price equal to the MRP sum and its own code", () => {
    expect(problems({})).toEqual([]);
    expect(problems({ price: 5798 })).toEqual([]);
    expect(problems({ id: existing.id, code: " bnd-run-kit " })).toEqual([]);
  });

  it("gives each sentence", () => {
    expect(problems({ name: "  ", code: "bnd-run kit" })).toEqual([
      "Enter a name for the bundle.",
      "Use BND- followed by capital letters, digits and single hyphens.",
    ]);
    expect(problems({ code: "bnd-run-kit" })).toEqual(["Another bundle already uses BND-RUN-KIT."]);
    expect(problems({ skuIds: [EMBER] })).toContain("A bundle needs at least 2 items.");
    expect(problems({ skuIds: Array<string>(11).fill(EMBER) })).toContain("A bundle holds at most 10 items.");
    expect(problems({ price: 1000, skuIds: [EMBER, EMBER] })).toEqual(["Pace Tee · Ember · M is listed twice. A bundle holds one of each item."]);
    expect(problems({ price: 1000, skuIds: [EMBER, "sku-classic-tee-bone-m"] })).toEqual(["ENZ-SS27-CLASSIC-TEE-BONE-M is not a SKU of an active style."]);
    expect(problems({ price: 0 })).toEqual([PRICE]);
    expect(problems({ price: 4999.001 })).toEqual([PRICE]);
    expect(problems({ price: 5798.01 })).toEqual([
      "The bundle price ₹5,798.01 is above the ₹5,798.00 MRP of its items. Sell at or below MRP.",
    ]);
  });
});

describe("bundleSplit", () => {
  const shares = (price: number, skuIds: string[]) => bundleSplit({ price, skuIds }, styles).map((l) => l.unitPrice);

  it("matches the worked examples", () => {
    expect(bundleSplit(draft, styles)).toEqual([
      { skuId: EMBER, unitPrice: 2154.62, listPrice: 2499 },
      { skuId: SAGE, unitPrice: 2844.38, listPrice: 3299 },
    ]);
    expect(shares(5999, [EMBER, BONE, CHARCOAL])).toEqual([1999.67, 1999.67, 1999.66]);
  });

  it("always adds up to the price with no negative share", () => {
    for (const price of [0.01, 0.02, 1, 4999.99, 5798]) {
      const got = shares(price, [EMBER, SAGE]);
      expect(Math.round(got.reduce((a, b) => a + b, 0) * 100)).toBe(Math.round(price * 100));
      expect(Math.min(...got)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("bundleAvailable", () => {
  const move = (skuId: string, qty: number, state: Movement["state"] = "ready") => ({ skuId, qty, state, locationId: "s1", ownerId: "co-in" }) as Movement;

  it("is the fewest ready pieces of any item", () => {
    expect(bundleAvailable(draft, [move(EMBER, 3), move(SAGE, 13)], "s1")).toBe(3);
    expect(bundleAvailable(draft, [move(EMBER, 3)], "s1")).toBe(0);
    expect(bundleAvailable(draft, [move(EMBER, 3), move(SAGE, 2, "reserved"), move(SAGE, 1, "held")], "s1")).toBe(0);
  });
});
