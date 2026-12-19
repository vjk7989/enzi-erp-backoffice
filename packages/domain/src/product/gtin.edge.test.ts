import { readFileSync } from "node:fs";
import { CompanySchema } from "../masters";
import { classify, findSkuByScan } from "../warehouse/scan";
import { assignGtins, ean13Modules, gs1PrefixProblem, gtinCheckDigit, isGtin13, isInStorePrefix } from "./gtin";
import { STYLE_SIZES, StyleSchema, skusOf, type Style } from "./style";

const styles = JSON.parse(
  readFileSync(new URL("../../../../apps/web/src/data/seed/stock/styles.json", import.meta.url), "utf8"),
) as Style[];
const companies = JSON.parse(
  readFileSync(new URL("../../../../apps/web/src/data/seed/companies.json", import.meta.url), "utf8"),
) as { id: string }[];

const ok = (r: ReturnType<typeof assignGtins>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const mergeInto = (base: readonly Style[], changed: readonly Style[]) => {
  const by = new Map(changed.map((s) => [s.id, s]));
  return base.map((s) => by.get(s.id) ?? s);
};
const allGtins = (list: readonly Style[]) => list.flatMap((s) => Object.values(s.gtins ?? {}));
const byCode = (list: readonly Style[], code: string) =>
  list.flatMap((s) => skusOf(s)).find((k) => k.code === code);

/** One colour, one size: exactly one SKU. */
const tiny = (code: string, extra: Partial<Style> = {}): Style =>
  ({
    ...styles.find((s) => s.code === "pace-tee")!,
    id: `sty-${code}`,
    code,
    colours: [styles.find((s) => s.code === "pace-tee")!.colours[0]!],
    sizes: ["M"],
    gtins: undefined,
    ...extra,
  }) as Style;

/** skusOf as it was before E6 (no gtin), to prove the output is unchanged. */
const oldSkusOf = (style: Style) => {
  const sizes = STYLE_SIZES.filter((s) => style.sizes.includes(s));
  return style.colours.flatMap((colour) =>
    sizes.map((size) => ({
      id: `sku-${style.code}-${colour.code}-${size}`.toLowerCase(),
      code: `ENZ-${style.season}-${style.code}-${colour.code}-${size}`.toUpperCase(),
      styleId: style.id,
      colour,
      size,
    })),
  );
};

describe("R1 isGtin13 edges", () => {
  it("is false for 12 or 14 digits, an inner space, letters and a wrong check digit; true trimmed", () => {
    expect(isGtin13("200000000001")).toBe(false);
    expect(isGtin13("20000000000150")).toBe(false);
    expect(isGtin13("200000 0000015")).toBe(false);
    expect(isGtin13("2000000 000015")).toBe(false);
    expect(isGtin13("20000000000I5")).toBe(false);
    expect(isGtin13("2000000000016")).toBe(false);
    expect(isGtin13("")).toBe(false);
    expect(isGtin13("  2000000000015  ")).toBe(true);
  });
  it("gives the three worked examples", () => {
    expect([gtinCheckDigit("890123456789"), gtinCheckDigit("200000000001"), gtinCheckDigit("400638133393")]).toEqual([0, 5, 1]);
    for (const g of ["8901234567890", "2000000000015", "4006381333931"]) expect(isGtin13(g)).toBe(true);
  });
  it("gives 0, not 10, when the weighted sum is a multiple of 10", () => {
    expect(gtinCheckDigit("000000000000")).toBe(0);
    expect(gtinCheckDigit("000000000001")).toBe(7);
    // 9 at the rightmost (weight 3 -> 27) + 3 at index 10 (weight 1) = 30
    expect(gtinCheckDigit("000000000039")).toBe(0);
    expect(isGtin13("0000000000390")).toBe(true);
    expect(isGtin13("0000000000391")).toBe(false);
  });
});

describe("R2 GS1 prefix edges", () => {
  it("checks digits before length", () => {
    expect(gs1PrefixProblem("12a")).toBe("Use digits only for the GS1 prefix.");
    expect(gs1PrefixProblem("200 0000")).toBe("Use digits only for the GS1 prefix.");
    expect(gs1PrefixProblem("-2000000")).toBe("Use digits only for the GS1 prefix.");
  });
  it("allows 7 and 10 digits, refuses 6 and 11, and treats blank as no prefix", () => {
    expect(gs1PrefixProblem("200000")).toBe("Use 7 to 10 digits for the GS1 prefix.");
    expect(gs1PrefixProblem("2000000")).toBeNull();
    expect(gs1PrefixProblem("2000000001")).toBeNull();
    expect(gs1PrefixProblem("20000000011")).toBe("Use 7 to 10 digits for the GS1 prefix.");
    expect(gs1PrefixProblem(" 2000000 ")).toBeNull();
    expect(gs1PrefixProblem("")).toBeNull();
    expect(gs1PrefixProblem("   ")).toBeNull();
  });
  it("marks only 2… prefixes as in-store", () => {
    expect(isInStorePrefix("2000000")).toBe(true);
    expect(isInStorePrefix("2900000")).toBe(true);
    expect(isInStorePrefix("8901234")).toBe(false);
    expect(isInStorePrefix("1200000")).toBe(false);
  });
});

describe("R3 assignGtins edges", () => {
  it("follows the seed worked example", () => {
    const r = ok(assignGtins(styles, "2000000"));
    expect(r.count).toBe(228);
    const all = mergeInto(styles, r.styles);
    expect(byCode(all, "ENZ-SS27-ARCH-CAP-CHARCOAL-M")?.gtin).toBe("2000000000015");
    expect(byCode(all, "ENZ-SS27-WARM-UP-ZIP-BONE-XL")?.gtin).toBe("2000000002286");
    expect(byCode(all, "ENZ-SS27-PACE-TEE-EMBER-S")?.gtin).toBe("2000000001166");
    expect(r.styles.find((s) => s.code === "classic-tee")).toBeUndefined();
    expect(skusOf(all.find((s) => s.code === "classic-tee")!).every((k) => k.gtin === undefined)).toBe(true);
    expect(allGtins(r.styles)).toHaveLength(228);
  });
  it("says every SKU has a barcode on a second run, and a new style starts at 2000000002293", () => {
    const once = mergeInto(styles, ok(assignGtins(styles, "2000000")).styles);
    expect(assignGtins(once, "2000000")).toEqual({ ok: false, error: "Every SKU of an active style has a barcode." });
    const r = ok(assignGtins([...once, tiny("zz-new")], "2000000"));
    expect(r.count).toBe(1);
    expect(r.styles.map((s) => s.code)).toEqual(["zz-new"]);
    expect(Object.values(r.styles[0]!.gtins!)).toEqual(["2000000002293"]);
  });
  it("refuses without a usable prefix", () => {
    const msg = { ok: false, error: "Set a GS1 prefix on the ENZI India company first." };
    expect(assignGtins(styles, undefined)).toEqual(msg);
    expect(assignGtins(styles, "")).toEqual(msg);
    expect(assignGtins(styles, "   ")).toEqual(msg);
  });
  it("gives the exact capacity sentence for 2000000001", () => {
    expect(assignGtins(styles, "2000000001")).toEqual({
      ok: false,
      error: "The GS1 prefix 2000000001 has room for 99 barcodes: 0 are used and 228 SKUs need one. Use a shorter prefix.",
    });
  });
  it("fills the capacity exactly, and refuses one past it", () => {
    const p = "2000000001";
    const holder = (ref: string) => tiny("aa-holder", { status: "discontinued", gtins: { "sku-orphan": p + ref + gtinCheckDigit(p + ref) } } as Partial<Style>);
    const fits = ok(assignGtins([holder("98"), tiny("bb-new")], p));
    expect(Object.values(fits.styles[0]!.gtins!)).toEqual([p + "99" + gtinCheckDigit(p + "99")]);
    expect(assignGtins([holder("99"), tiny("bb-new")], p)).toEqual({
      ok: false,
      error: `The GS1 prefix ${p} has room for 99 barcodes: 1 are used and 1 SKUs need one. Use a shorter prefix.`,
    });
  });
  it("raises the next reference past an orphaned GTIN (2000000009993 -> 1000)", () => {
    const withOrphan = styles.map((s) =>
      s.code === "classic-tee" ? ({ ...s, gtins: { "sku-gone-x-m": "2000000009993" } } as Style) : s,
    );
    const all = mergeInto(withOrphan, ok(assignGtins(withOrphan, "2000000")).styles);
    expect(byCode(all, "ENZ-SS27-ARCH-CAP-CHARCOAL-M")?.gtin).toBe("2000000010007");
    expect(allGtins(all)).not.toContain("2000000000015");
  });
  it("ignores GTINs under a different prefix when finding the highest", () => {
    const withOther = styles.map((s) =>
      s.code === "classic-tee" ? ({ ...s, gtins: { "sku-gone-x-m": "8901234567890" } } as Style) : s,
    );
    const all = mergeInto(withOther, ok(assignGtins(withOther, "2000000")).styles);
    expect(byCode(all, "ENZ-SS27-ARCH-CAP-CHARCOAL-M")?.gtin).toBe("2000000000015");
  });
  it("returns only the styles that changed and keeps existing GTINs", () => {
    const once = mergeInto(styles, ok(assignGtins(styles, "2000000")).styles);
    const pace = once.find((s) => s.code === "pace-tee")!;
    const keep = pace.gtins!["sku-pace-tee-ember-s"]!;
    const gtins = { ...pace.gtins };
    delete gtins["sku-pace-tee-ember-m"];
    const holed = once.map((s) => (s.id === pace.id ? ({ ...s, gtins } as Style) : s));
    const r = ok(assignGtins(holed, "2000000"));
    expect(r.count).toBe(1);
    expect(r.styles.map((s) => s.id)).toEqual([pace.id]);
    expect(r.styles[0]!.gtins!["sku-pace-tee-ember-s"]).toBe(keep);
    // the freed reference is never reused: next after the highest (228)
    expect(r.styles[0]!.gtins!["sku-pace-tee-ember-m"]).toBe("2000000002293");
  });
  it("never repeats a GTIN across all styles, and every one is valid", () => {
    const all = mergeInto(styles, ok(assignGtins(styles, "2000000")).styles);
    const g = allGtins(all);
    expect(new Set(g).size).toBe(g.length);
    expect(g.every(isGtin13)).toBe(true);
    const ids = all.flatMap((s) => Object.keys(s.gtins ?? {}));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("orders by style code whatever the input order", () => {
    const a = ok(assignGtins(styles, "2000000"));
    const b = ok(assignGtins([...styles].reverse(), "2000000"));
    const key = (r: typeof a) => r.styles.map((s) => [s.code, s.gtins]);
    expect(key(b)).toEqual(key(a));
    const codes = a.styles.map((s) => s.code);
    expect(codes).toEqual([...codes].sort());
  });
});

describe("R4 findSkuByScan edges", () => {
  const skus = [
    { id: "sku-pace-tee-ember-s", code: "ENZ-SS27-PACE-TEE-EMBER-S", gtin: "2000000001166" },
    { id: "sku-pace-tee-ember-m", code: "ENZ-SS27-PACE-TEE-EMBER-M" },
  ];
  it("matches code and id in any case, trimmed, and the GTIN exactly", () => {
    expect(findSkuByScan("  enz-ss27-pace-tee-ember-s ", skus)).toBe(skus[0]);
    expect(findSkuByScan("SKU-PACE-TEE-EMBER-M", skus)).toBe(skus[1]);
    expect(findSkuByScan(" 2000000001166\n", skus)).toBe(skus[0]);
  });
  it("gives undefined for blank, unknown, a wrong check digit and a shared GTIN", () => {
    expect(findSkuByScan("", skus)).toBeUndefined();
    expect(findSkuByScan("   ", skus)).toBeUndefined();
    expect(findSkuByScan("ENZ-NOPE", skus)).toBeUndefined();
    expect(findSkuByScan("2000000001167", skus)).toBeUndefined();
    const shared = [skus[0]!, { ...skus[1]!, gtin: "2000000001166" }];
    expect(findSkuByScan("2000000001166", shared)).toBeUndefined();
  });
  it("gives undefined when the code names one SKU and the GTIN another", () => {
    const clash = [
      { id: "sku-a", code: "2000000001166" },
      { id: "sku-b", code: "ENZ-B", gtin: "2000000001166" },
    ];
    expect(findSkuByScan("2000000001166", clash)).toBeUndefined();
  });
  it("classify gives sku for a GTIN only when exactly one SKU holds it, carton and shipment first", () => {
    expect(classify("2000000001166", skus, [])).toBe("sku");
    expect(classify("2000000001167", skus, [])).toBe("unknown");
    const shared = [skus[0]!, { ...skus[1]!, gtin: "2000000001166" }];
    expect(classify("2000000001166", shared, [])).toBe("unknown");
    const tricky = [{ id: "x", code: "TR-123456-C1", gtin: "SHP-123456" }];
    expect(classify("tr-123456-c1", tricky, [])).toBe("carton");
    expect(classify("SHP-123456", tricky, [])).toBe("shipment");
  });
});

describe("R5 ean13Modules edges", () => {
  it("gives the two worked strings exactly", () => {
    expect(ean13Modules("4006381333931")).toBe(
      "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101",
    );
    expect(ean13Modules("2000000000015")).toBe(
      "10100011010001101010011101001110001101010011101010111001011100101110010111001011001101001110101",
    );
  });
  it("has the guards at offsets 0, 45 and 92 and 95 modules", () => {
    const m = ean13Modules("2000000001166")!;
    expect(m).toHaveLength(95);
    expect(m.slice(0, 3)).toBe("101");
    expect(m.slice(45, 50)).toBe("01010");
    expect(m.slice(92)).toBe("101");
    expect(/^[01]+$/.test(m)).toBe(true);
  });
  it("gives null for an invalid GTIN", () => {
    expect(ean13Modules("4006381333932")).toBeNull();
    expect(ean13Modules("400638133393")).toBeNull();
    expect(ean13Modules("")).toBeNull();
    expect(ean13Modules("40063813339a1")).toBeNull();
  });
});

describe("Schemas (§2.2)", () => {
  it("skusOf is deep-equal to before for every seeded style, with no gtin key", () => {
    expect(styles).toHaveLength(24);
    for (const s of styles) {
      const now = skusOf(s);
      expect(now).toStrictEqual(oldSkusOf(s));
      expect(now.some((k) => "gtin" in k)).toBe(false);
    }
  });
  it("skusOf puts gtin only on SKUs that have one, and ignores orphaned keys", () => {
    const pace = styles.find((s) => s.code === "pace-tee")!;
    const out = skusOf({ ...pace, gtins: { "sku-pace-tee-ember-s": "2000000001166", "sku-gone": "2000000000015" } });
    expect(out.filter((k) => "gtin" in k).map((k) => [k.id, k.gtin])).toEqual([["sku-pace-tee-ember-s", "2000000001166"]]);
    expect(out).toHaveLength(skusOf(pace).length);
  });
  it("StyleSchema refuses a bad GTIN with the R1 sentence and accepts a good one", () => {
    const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
    const pace = { ...stamp, ...styles.find((s) => s.code === "pace-tee")! };
    expect(StyleSchema.safeParse(pace).success).toBe(true);
    expect(StyleSchema.safeParse({ ...pace, gtins: { "sku-pace-tee-ember-s": "2000000001166" } }).success).toBe(true);
    for (const bad of ["2000000001167", "200000000116", "abc"]) {
      const r = StyleSchema.safeParse({ ...pace, gtins: { "sku-pace-tee-ember-s": bad } });
      expect(r.success).toBe(false);
      expect(r.error?.issues.map((i) => i.message)).toContain("Use a 13-digit GTIN with the right check digit.");
    }
  });
  it("CompanySchema takes a 7-10 digit gs1Prefix and refuses others", () => {
    const coIn = { createdAt: "x", updatedAt: "x", ...companies.find((c) => c.id === "co-in")! };
    expect(CompanySchema.safeParse(coIn).success).toBe(true);
    for (const p of ["2000000", "2000000001"]) expect(CompanySchema.safeParse({ ...coIn, gs1Prefix: p }).success).toBe(true);
    for (const p of ["200000", "20000000011", "200000a", "", " 2000000"]) {
      expect(CompanySchema.safeParse({ ...coIn, gs1Prefix: p }).success).toBe(false);
    }
  });
});
