import { STYLE_SIZES, StyleSchema, parseSkuId, skusOf, type Style } from "./style";

const style = (over: Partial<Style> = {}): Style => ({
  id: "sty-x",
  createdAt: "2026-12-10T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
  code: "pace-tee",
  name: "Pace Tee",
  category: "tops",
  gender: "unisex",
  season: "SS27",
  colours: [{ code: "ember", name: "Ember", swatch: "ember" }],
  sizes: [...STYLE_SIZES],
  mrp: 2499,
  cost: 820,
  hsn: "6109",
  status: "active",
  ...over,
});

const LEDGER_ID = /^sku-[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]+-(xs|s|m|l|xl|xxl)$/;

describe("skusOf / parseSkuId edges", () => {
  it.each(["a-b-c-d", "stride-long-sleeve", "tee-2027", "tee-xl", "sku", "x"])(
    "round-trips style code %j (several hyphens, digits, size-like segments)",
    (code) => {
      const s = style({ code, colours: [{ code: "red2", name: "Red", swatch: "ember" }] });
      expect(StyleSchema.safeParse(s).success).toBe(true);
      const skus = skusOf(s);
      expect(skus).toHaveLength(6);
      for (const sku of skus) {
        expect(sku.id).toMatch(LEDGER_ID);
        expect(sku.id).toBe(`sku-${code}-red2-${sku.size.toLowerCase()}`);
        expect(sku.code).toBe(`ENZ-SS27-${code.toUpperCase()}-RED2-${sku.size}`);
        expect(parseSkuId(sku.id)).toEqual({ styleCode: code, colourCode: "red2", size: sku.size });
      }
    },
  );

  it("splits from the right: the last two segments are colour and size, the rest is the style", () => {
    expect(parseSkuId("sku-a-b-c-d-red-xxl")).toEqual({ styleCode: "a-b-c-d", colourCode: "red", size: "XXL" });
    expect(parseSkuId("sku-tee-xl-ember-s")).toEqual({ styleCode: "tee-xl", colourCode: "ember", size: "S" });
  });

  it("a colour code containing a hyphen is refused by the schema", () => {
    for (const code of ["dark-red", "-red", "red-", "Ember", "", "em ber"]) {
      expect(StyleSchema.safeParse(style({ colours: [{ code, name: "C", swatch: "ember" }] })).success).toBe(false);
    }
  });

  it("style codes that break the kebab-case rule are refused", () => {
    for (const code of ["", "pace_tee", "pace tee", "Pace-tee", "pace--tee", "-pace", "pace-"]) {
      expect(StyleSchema.safeParse(style({ code })).success).toBe(false);
    }
  });

  it.each([
    "sku-pace-tee-ember-xxxl",
    "sku-pace-tee-ember-2xl",
    "sku-pace-tee-ember-free",
    "sku-pace-tee-ember-",
    "sku-pace-tee-ember-x",
  ])("unknown size %j gives null", (id) => {
    expect(parseSkuId(id)).toBeNull();
  });

  it("the schema refuses an unknown or lower-case size", () => {
    expect(StyleSchema.safeParse(style({ sizes: ["XXXL" as never] })).success).toBe(false);
    expect(StyleSchema.safeParse(style({ sizes: ["s" as never] })).success).toBe(false);
  });

  it.each(["sku", "sku-", "sku-s", "sku-ember-s", "sku--ember-s", "sku-pace-tee--s", "sku-pace-tee-ember", "-pace-tee-ember-s"])(
    "too few or empty segments %j gives null",
    (id) => {
      expect(parseSkuId(id)).toBeNull();
    },
  );

  it.each(["SKU-PACE-TEE-EMBER-S", "sku-pace-tee-ember-S", "sku-Pace-tee-ember-s", "ENZ-SS27-PACE-TEE-EMBER-S"])(
    "upper-case input %j gives null (ids are lower case)",
    (id) => {
      expect(parseSkuId(id)).toBeNull();
    },
  );

  it.each([" sku-pace-tee-ember-s", "sku-pace-tee-ember-s ", "sku-pace-tee-ember-s\n", "\tsku-pace-tee-ember-s", "sku-pace tee-ember-s", "sku-pace-tee-ember- s"])(
    "whitespace %j gives null",
    (id) => {
      expect(parseSkuId(id)).toBeNull();
    },
  );

  it("no colours or no sizes: no SKUs, and the schema refuses both", () => {
    expect(skusOf(style({ colours: [] }))).toEqual([]);
    expect(skusOf(style({ sizes: [] }))).toEqual([]);
    expect(skusOf(style({ colours: [], sizes: [] }))).toEqual([]);
    expect(StyleSchema.safeParse(style({ colours: [] })).success).toBe(false);
    expect(StyleSchema.safeParse(style({ sizes: [] })).success).toBe(false);
  });

  it("a discontinued style keeps the same SKU ids as when it was active", () => {
    const active = skusOf(style()).map((s) => s.id);
    expect(skusOf(style({ status: "discontinued" })).map((s) => s.id)).toEqual(active);
  });

  it("duplicate colour codes are refused by the schema", () => {
    const c = { code: "ember", name: "Ember", swatch: "ember" };
    expect(StyleSchema.safeParse(style({ colours: [c, { ...c, name: "Ember 2" }] })).success).toBe(false);
  });

  it("duplicate sizes still give one SKU per colour and size, in XS to XXL order", () => {
    const skus = skusOf(style({ sizes: ["XXL", "S", "S", "XS", "XXL"] }));
    expect(skus.map((s) => s.size)).toEqual(["XS", "S", "XXL"]);
    expect(new Set(skus.map((s) => s.id)).size).toBe(skus.length);
  });

  it("colour × size count, with colours in stored order", () => {
    const skus = skusOf(
      style({
        colours: [
          { code: "bone", name: "Bone", swatch: "bone" },
          { code: "ember", name: "Ember", swatch: "ember" },
        ],
        sizes: ["M", "XS"],
      }),
    );
    expect(skus.map((s) => s.id)).toEqual(["sku-pace-tee-bone-xs", "sku-pace-tee-bone-m", "sku-pace-tee-ember-xs", "sku-pace-tee-ember-m"]);
  });

  it("the season is in the display code, not in the id", () => {
    const [sku] = skusOf(style({ season: "aw28", sizes: ["M"] }));
    expect(sku.id).toBe("sku-pace-tee-ember-m");
    expect(sku.code).toBe("ENZ-AW28-PACE-TEE-EMBER-M");
  });

  it("MRP and cost must be above zero (both sides of the limit)", () => {
    expect(StyleSchema.safeParse(style({ mrp: 0.01, cost: 0.01 })).success).toBe(true);
    for (const v of [0, -0.01, Number.NaN]) {
      expect(StyleSchema.safeParse(style({ mrp: v })).success).toBe(false);
      expect(StyleSchema.safeParse(style({ cost: v })).success).toBe(false);
    }
  });
});
