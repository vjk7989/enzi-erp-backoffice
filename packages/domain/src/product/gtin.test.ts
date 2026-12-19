import { readFileSync } from "node:fs";
import { CompanySchema } from "../masters";
import { classify, findSkuByScan } from "../warehouse/scan";
import { assignGtins, ean13Modules, gs1PrefixProblem, gtinCheckDigit, isGtin13, isInStorePrefix } from "./gtin";
import { StyleSchema, skusOf, type Style } from "./style";

const styles = JSON.parse(
  readFileSync(new URL("../../../../apps/web/src/data/seed/stock/styles.json", import.meta.url), "utf8"),
) as Style[];

const assigned = () => {
  const r = assignGtins(styles, "2000000");
  if (!r.ok) throw new Error(r.error);
  return r;
};
const merged = () => {
  const by = new Map(assigned().styles.map((s) => [s.id, s]));
  return styles.map((s) => by.get(s.id) ?? s);
};

describe("GTIN-13 check digit (R1)", () => {
  it("computes the worked examples", () => {
    expect(gtinCheckDigit("890123456789")).toBe(0);
    expect(gtinCheckDigit("200000000001")).toBe(5);
    expect(gtinCheckDigit("400638133393")).toBe(1);
    expect(isGtin13("8901234567890")).toBe(true);
    expect(isGtin13("2000000000015")).toBe(true);
    expect(isGtin13("4006381333931")).toBe(true);
  });
  it("refuses 12 or 14 digits, letters and a wrong check digit", () => {
    expect(isGtin13("890123456789")).toBe(false);
    expect(isGtin13("89012345678900")).toBe(false);
    expect(isGtin13("89012345678a0")).toBe(false);
    expect(isGtin13("8901234567891")).toBe(false);
  });
});

describe("GS1 prefix (R2)", () => {
  it("gives the sentences in order and null when fine", () => {
    expect(gs1PrefixProblem("")).toBeNull();
    expect(gs1PrefixProblem("  ")).toBeNull();
    expect(gs1PrefixProblem("20a0000")).toBe("Use digits only for the GS1 prefix.");
    expect(gs1PrefixProblem("200000")).toBe("Use 7 to 10 digits for the GS1 prefix.");
    expect(gs1PrefixProblem("20000000000")).toBe("Use 7 to 10 digits for the GS1 prefix.");
    expect(gs1PrefixProblem("2000000")).toBeNull();
    expect(gs1PrefixProblem("2000000001")).toBeNull();
  });
  it("knows the in-store range", () => {
    expect(isInStorePrefix("2000000")).toBe(true);
    expect(isInStorePrefix("8901234")).toBe(false);
  });
  it("is accepted on a company", () => {
    const co = { id: "co-in", createdAt: "x", updatedAt: "x", name: "ENZI India", country: "IN", currency: "INR", gs1Prefix: "2000000" };
    expect(CompanySchema.safeParse(co).success).toBe(true);
    expect(CompanySchema.safeParse({ ...co, gs1Prefix: "12" }).success).toBe(false);
  });
});

describe("bulk assign (R3)", () => {
  it("follows the worked example on the seed", () => {
    const r = assigned();
    expect(r.count).toBe(228);
    const skus = merged().flatMap((s) => skusOf(s));
    const withGtin = skus.filter((k) => k.gtin);
    expect(withGtin).toHaveLength(228);
    expect(withGtin.some((k) => k.styleId === "sty-classic-tee")).toBe(false);
    const ordered = [...merged()]
      .sort((a, b) => (a.code < b.code ? -1 : 1))
      .flatMap((s) => skusOf(s))
      .filter((k) => k.gtin)
      .map((k) => k.gtin);
    expect(ordered[0]).toBe("2000000000015");
    expect(ordered[227]).toBe("2000000002286");
    expect(skus.find((k) => k.code === "ENZ-SS27-PACE-TEE-EMBER-S")?.gtin).toBe("2000000001166");
    expect(new Set(ordered).size).toBe(228);
  });
  it("says so on a second run, with no prefix and with a short prefix", () => {
    expect(assignGtins(merged(), "2000000")).toEqual({ ok: false, error: "Every SKU of an active style has a barcode." });
    expect(assignGtins(styles, undefined)).toEqual({ ok: false, error: "Set a GS1 prefix on the ENZI India company first." });
    expect(assignGtins(styles, "2000000001")).toEqual({
      ok: false,
      error: "The GS1 prefix 2000000001 has room for 99 barcodes: 0 are used and 228 SKUs need one. Use a shorter prefix.",
    });
  });
  it("continues after an orphaned GTIN", () => {
    const [first, ...rest] = styles;
    const orphaned = [{ ...first!, gtins: { "sku-gone-x-s": "2000000009993" } }, ...rest];
    const r = assignGtins(orphaned, "2000000");
    if (!r.ok) throw new Error(r.error);
    const all = r.styles.flatMap((s) => Object.values(s.gtins ?? {})).filter((g) => g !== "2000000009993");
    expect(all.sort()[0]!.slice(0, 12)).toBe("200000001000");
  });
});

describe("EAN-13 modules (R5)", () => {
  it("draws the worked examples", () => {
    expect(ean13Modules("4006381333931")).toBe(
      "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101",
    );
    expect(ean13Modules("2000000000015")).toBe(
      "10100011010001101010011101001110001101010011101010111001011100101110010111001011001101001110101",
    );
    expect(ean13Modules("2000000000015")).toHaveLength(95);
    expect(ean13Modules("2000000000016")).toBeNull();
  });
});

describe("scan lookup (R4)", () => {
  const skus = [
    { id: "sku-a-s", code: "ENZ-A-S", gtin: "2000000000015" },
    { id: "sku-b-s", code: "ENZ-B-S", gtin: "2000000000022" },
  ];
  it("matches by code, id and GTIN", () => {
    expect(findSkuByScan(" enz-a-s ", skus)).toBe(skus[0]);
    expect(findSkuByScan("SKU-B-S", skus)).toBe(skus[1]);
    expect(findSkuByScan("2000000000022", skus)).toBe(skus[1]);
  });
  it("finds nothing for blank, unknown, a wrong check digit or a shared GTIN", () => {
    expect(findSkuByScan("  ", skus)).toBeUndefined();
    expect(findSkuByScan("nope", skus)).toBeUndefined();
    expect(findSkuByScan("2000000000016", skus)).toBeUndefined();
    expect(findSkuByScan("2000000000015", [...skus, { id: "sku-c-s", code: "ENZ-C-S", gtin: "2000000000015" }])).toBeUndefined();
  });
  it("classify returns sku for a GTIN, carton and shipment first", () => {
    expect(classify("2000000000015", skus, [])).toBe("sku");
    expect(classify("TR-000001-C2", skus, [])).toBe("carton");
    expect(classify("SHP-000001", skus, [])).toBe("shipment");
  });
});

describe("style and SKU (R1, 2.2)", () => {
  it("leaves GTIN-free styles without a gtin key", () => {
    for (const s of styles) for (const k of skusOf(s)) expect("gtin" in k).toBe(false);
  });
  it("puts gtin on the SKUs that hold one and refuses a bad one", () => {
    const s = { ...styles[0]!, gtins: { "sku-pace-tee-ember-s": "2000000000015" } };
    expect(skusOf(s).find((k) => k.id === "sku-pace-tee-ember-s")?.gtin).toBe("2000000000015");
    const bad = StyleSchema.safeParse({ ...s, gtins: { "sku-pace-tee-ember-s": "2000000000016" } });
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain("Use a 13-digit GTIN with the right check digit.");
  });
});
