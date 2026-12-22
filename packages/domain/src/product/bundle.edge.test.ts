import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import { bundleAvailable, bundleProblems, bundleSplit, type Bundle, type BundleDraft } from "./bundle";
import type { Style } from "./style";

// E7.1 edge cases, written from the diff and docs/bmad/epics/e7-bundles-conversion.md §2.1 R1-R3 and §6 E7.1 AC 1-3.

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
  cost: 1,
  hsn: "6109",
  status,
});

const styles = [
  style("pace-tee", 2499, [["ember", "Ember"], ["bone", "Bone"], ["charcoal", "Charcoal"]]),
  style("flex-jogger", 3299, [["sage", "Sage"], ["charcoal", "Charcoal"]]),
  style("classic-tee", 2199, [["bone", "Bone"]], "discontinued"),
  // Awkward MRPs: 0.10 + 0.20 is not 0.30 in floating point; 60,000 shows lakh grouping.
  style("dime-pin", 0.1, [["bone", "Bone"]]),
  style("fifth-pin", 0.2, [["bone", "Bone"]]),
  style("big-coat", 60000, [["ember", "Ember"], ["bone", "Bone"]]),
];
const EMBER = "sku-pace-tee-ember-m";
const BONE = "sku-pace-tee-bone-m";
const CHARCOAL = "sku-pace-tee-charcoal-m";
const SAGE = "sku-flex-jogger-sage-m";
const CLASSIC = "sku-classic-tee-bone-m";
/** The 10 different active SKUs of the pace tee and the flex jogger. */
const TEN = [
  ...["ember", "bone", "charcoal"].flatMap((c) => [`sku-pace-tee-${c}-m`, `sku-pace-tee-${c}-l`]),
  ...["sage", "charcoal"].flatMap((c) => [`sku-flex-jogger-${c}-m`, `sku-flex-jogger-${c}-l`]),
];

const draft: BundleDraft = { code: "BND-SET-A", name: "Set A", price: 4999, skuIds: [EMBER, SAGE], status: "active" };
const existing: Bundle = { ...draft, id: "bnd-run-kit", code: "BND-RUN-KIT", createdAt: "", updatedAt: "" };
const problems = (patch: Partial<BundleDraft>) => bundleProblems({ ...draft, ...patch }, { styles, bundles: [existing] });

const NAME = "Enter a name for the bundle.";
const CODE = "Use BND- followed by capital letters, digits and single hyphens.";
const MIN = "A bundle needs at least 2 items.";
const MAX = "A bundle holds at most 10 items.";
const PRICE = "Enter a bundle price above ₹0 in rupees and paise.";

describe("E7.1 AC1 bundleProblems: order of the R1 sentences", () => {
  it("lists every refusal in R1 order: name, code, count, repeated child, inactive child, price", () => {
    const skuIds = [EMBER, EMBER, CLASSIC, ...TEN.filter((id) => id !== EMBER).slice(0, 8)];
    expect(skuIds).toHaveLength(11);
    expect(problems({ name: " ", code: "BND-", skuIds, price: 0 })).toEqual([
      NAME,
      CODE,
      MAX,
      "Pace Tee · Ember · M is listed twice. A bundle holds one of each item.",
      "ENZ-SS27-CLASSIC-TEE-BONE-M is not a SKU of an active style.",
      PRICE,
    ]);
  });

  it("puts the duplicate-code sentence before the item count", () => {
    expect(problems({ code: " bnd-run-kit ", skuIds: [EMBER], price: 100 })).toEqual(["Another bundle already uses BND-RUN-KIT.", MIN]);
  });
});

describe("E7.1 AC1 bundleProblems: code", () => {
  it("upper-cases and trims before the pattern check", () => {
    expect(problems({ code: "  bnd-set-a2 " })).toEqual([]);
  });

  it.each(["BND-", "BND", "BND--A", "BND-A-", "-BND-A", "BND-SET_A", "BND SET", "ENZ-SS27-PACE-TEE-EMBER-M", ""])(
    "refuses the code %j",
    (code) => {
      expect(problems({ code })).toEqual([CODE]);
    },
  );
});

describe("E7.1 AC1 bundleProblems: items", () => {
  it("accepts 2 and 10 different items; refuses 0, 1 and 11", () => {
    expect(problems({ skuIds: [EMBER, SAGE] })).toEqual([]);
    expect(problems({ skuIds: TEN })).toEqual([]);
    expect(problems({ skuIds: [] })).toEqual([MIN]);
    expect(problems({ skuIds: [SAGE], price: 100 })).toEqual([MIN]);
    const eleven = problems({ skuIds: [...TEN, "sku-dime-pin-bone-m"] });
    expect(eleven).toEqual([MAX]);
  });

  it("trims ids before finding a repeat, and names a repeat once however often it appears", () => {
    expect(problems({ skuIds: [EMBER, ` ${EMBER} `], price: 100 })).toEqual([
      "Pace Tee · Ember · M is listed twice. A bundle holds one of each item.",
    ]);
    expect(problems({ skuIds: [SAGE, SAGE, SAGE], price: 100 })).toEqual([
      "Flex Jogger · Sage · M is listed twice. A bundle holds one of each item.",
    ]);
  });

  it("quotes an unknown id as typed and skips the MRP check it cannot make", () => {
    expect(problems({ skuIds: [EMBER, "sku-nope"], price: 999_999 })).toEqual(["sku-nope is not a SKU of an active style."]);
  });
});

describe("E7.1 AC1 bundleProblems: price against MRP (Legal Metrology)", () => {
  it("accepts the smallest price and one decimal; refuses 0, negative, a third decimal, NaN, Infinity and 1e12", () => {
    expect(problems({ price: 0.01 })).toEqual([]);
    expect(problems({ price: 4999.1 })).toEqual([]);
    for (const price of [0, -0.01, -1, 0.001, 4999.001, Number.NaN, Number.POSITIVE_INFINITY, 1e12]) {
      expect(problems({ price }), String(price)).toEqual([PRICE]);
    }
  });

  it("accepts price = MRP sum and refuses +0.01, summing in paise (0.10 + 0.20 = 0.30)", () => {
    const pins = ["sku-dime-pin-bone-m", "sku-fifth-pin-bone-m"];
    expect(problems({ skuIds: pins, price: 0.3 })).toEqual([]);
    expect(problems({ skuIds: pins, price: 0.31 })).toEqual([
      "The bundle price ₹0.31 is above the ₹0.30 MRP of its items. Sell at or below MRP.",
    ]);
    expect(problems({ skuIds: [EMBER, SAGE], price: 5798 })).toEqual([]);
    expect(problems({ skuIds: [EMBER, SAGE], price: 5798.01 })).toEqual([
      "The bundle price ₹5,798.01 is above the ₹5,798.00 MRP of its items. Sell at or below MRP.",
    ]);
  });

  it("prints money with en-IN lakh grouping in the MRP sentence", () => {
    const coats = ["sku-big-coat-ember-m", "sku-big-coat-bone-m"];
    expect(problems({ skuIds: coats, price: 120000 })).toEqual([]);
    expect(problems({ skuIds: coats, price: 120000.01 })).toEqual([
      "The bundle price ₹1,20,000.01 is above the ₹1,20,000.00 MRP of its items. Sell at or below MRP.",
    ]);
  });
});

describe("E7.1 AC2 bundleSplit", () => {
  const split = (price: number, skuIds: string[]) => bundleSplit({ price, skuIds }, styles);
  const paise = (lines: { unitPrice: number }[]) => lines.reduce((sum, l) => sum + Math.round(l.unitPrice * 100), 0);

  it("keeps skuIds order and the MRP as listPrice (Run kit reversed)", () => {
    expect(split(4999, [SAGE, EMBER])).toEqual([
      { skuId: SAGE, unitPrice: 2844.38, listPrice: 3299 },
      { skuId: EMBER, unitPrice: 2154.62, listPrice: 2499 },
    ]);
  });

  it("gives ties to the earlier item: 0.01 and 1.00 over 3 equal MRPs", () => {
    const trio = [EMBER, BONE, CHARCOAL];
    expect(split(0.01, trio).map((l) => l.unitPrice)).toEqual([0.01, 0, 0]);
    expect(split(0.02, trio).map((l) => l.unitPrice)).toEqual([0.01, 0.01, 0]);
    expect(split(1, trio).map((l) => l.unitPrice)).toEqual([0.34, 0.33, 0.33]);
    expect(split(5999, trio).map((l) => l.unitPrice)).toEqual([1999.67, 1999.67, 1999.66]);
  });

  it("sums to the price exactly, never negative, for awkward prices and mixed MRPs", () => {
    const sets = [[EMBER, SAGE, BONE], TEN, ["sku-dime-pin-bone-m", "sku-fifth-pin-bone-m", "sku-big-coat-ember-m"]];
    for (const skuIds of sets) {
      for (const price of [0.01, 0.03, 1, 9999.99, 3333.33, 0.07]) {
        const lines = split(price, skuIds);
        expect(paise(lines), `${price} over ${skuIds.length}`).toBe(Math.round(price * 100));
        for (const l of lines) {
          expect(l.unitPrice).toBeGreaterThanOrEqual(0);
          // Whole paise: no third decimal sneaks into a share.
          expect(Math.abs(l.unitPrice * 100 - Math.round(l.unitPrice * 100))).toBeLessThan(1e-6);
        }
      }
    }
  });

  it("gives each item its own MRP when the price equals the MRP sum", () => {
    const lines = split(2499 + 3299 + 2499, [EMBER, SAGE, BONE]);
    expect(lines.map((l) => l.unitPrice)).toEqual([2499, 3299, 2499]);
    expect(lines.map((l) => l.listPrice)).toEqual([2499, 3299, 2499]);
  });

  it("refuses an item that is not in the catalogue", () => {
    expect(() => split(100, [EMBER, "sku-gone"])).toThrow("Unknown item sku-gone");
  });
});

describe("E7.1 AC3 bundleAvailable", () => {
  const move = (skuId: string, qty: number, over: Partial<Movement> = {}) =>
    ({ skuId, qty, state: "ready", locationId: "s1", ownerId: "co-in", ...over }) as Movement;
  const trio = { skuIds: [EMBER, BONE, CHARCOAL] };

  it("is the fewest ready pieces of any item, and net of sales", () => {
    expect(bundleAvailable(trio, [move(EMBER, 9), move(BONE, 4), move(CHARCOAL, 7), move(BONE, -1)], "s1")).toBe(3);
  });

  it("counts no held, reserved, inspection, on-the-way, other-place or other-owner stock", () => {
    const ledger = [
      move(EMBER, 5),
      move(BONE, 5),
      move(CHARCOAL, 2, { state: "held" }),
      move(CHARCOAL, 2, { state: "reserved" }),
      move(CHARCOAL, 2, { state: "awaiting-inspection" }),
      move(CHARCOAL, 2, { state: "on-the-way" }),
      move(CHARCOAL, 2, { locationId: "s2" }),
      move(CHARCOAL, 2, { ownerId: "sg" }),
    ];
    expect(bundleAvailable(trio, ledger, "s1")).toBe(0);
    expect(bundleAvailable(trio, [...ledger, move(CHARCOAL, 1)], "s1")).toBe(1);
  });

  it("is never below 0 and is 0 with no items or an empty ledger", () => {
    expect(bundleAvailable(trio, [move(EMBER, 4), move(BONE, 4), move(CHARCOAL, -2)], "s1")).toBe(0);
    expect(bundleAvailable({ skuIds: [] }, [move(EMBER, 4)], "s1")).toBe(0);
    expect(bundleAvailable(trio, [], "s1")).toBe(0);
  });
});
