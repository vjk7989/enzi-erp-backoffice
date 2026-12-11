import { StyleSchema, parseSkuId, skusOf, type Style } from "./style";

const base: Style = {
  id: "sty-pace-tee",
  createdAt: "x",
  updatedAt: "x",
  code: "pace-tee",
  name: "Pace Tee",
  category: "tops",
  gender: "unisex",
  season: "SS27",
  colours: [
    { code: "ember", name: "Ember", swatch: "ember" },
    { code: "bone", name: "Bone", swatch: "bone" },
  ],
  sizes: ["XL", "S"],
  mrp: 2499,
  cost: 820,
  hsn: "6109",
  status: "active",
};

describe("skusOf", () => {
  it("derives colour x size SKUs with lowercase ids and upper-case codes, sizes in order", () => {
    const skus = skusOf(base);
    expect(skus).toHaveLength(4);
    expect(skus[0]).toMatchObject({ id: "sku-pace-tee-ember-s", code: "ENZ-SS27-PACE-TEE-EMBER-S", styleId: "sty-pace-tee", size: "S" });
    expect(skus[1].id).toBe("sku-pace-tee-ember-xl");
    expect(new Set(skus.map((s) => s.id)).size).toBe(4);
  });

  it("gives sku-pace-tee-ember-xs for Pace Tee Ember XS", () => {
    const sku = skusOf({ ...base, sizes: ["XS"] })[0];
    expect(sku.id).toBe("sku-pace-tee-ember-xs");
    expect(sku.code).toBe("ENZ-SS27-PACE-TEE-EMBER-XS");
  });

  it("still derives SKUs for a discontinued style", () => {
    expect(skusOf({ ...base, status: "discontinued" })).toHaveLength(4);
  });

  it("gives nothing for a style with no sizes or colours", () => {
    expect(skusOf({ ...base, sizes: [] })).toEqual([]);
    expect(skusOf({ ...base, colours: [] })).toEqual([]);
  });
});

describe("parseSkuId", () => {
  it("round-trips a derived id", () => {
    for (const s of skusOf(base)) {
      expect(parseSkuId(s.id)).toEqual({ styleCode: "pace-tee", colourCode: s.colour.code, size: s.size });
    }
  });

  it.each(["", "sku-pace-tee-ember", "sku-pace-tee-ember-xxxl", "pace-tee-ember-s", "sku-PACE-ember-s", "sku-ember-s"])("refuses %j", (id) => {
    expect(parseSkuId(id)).toBeNull();
  });
});

describe("StyleSchema", () => {
  it("accepts a good style", () => {
    expect(StyleSchema.safeParse(base).success).toBe(true);
  });

  it("refuses empty sizes or colours, repeated colour codes, and non-positive prices", () => {
    expect(StyleSchema.safeParse({ ...base, sizes: [] }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, colours: [] }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, colours: [base.colours[0], base.colours[0]] }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, mrp: 0 }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, cost: -1 }).success).toBe(false);
  });

  it("refuses bad codes: upper case, double or edge hyphens, hyphen in a colour code", () => {
    for (const code of ["PACE-TEE", "pace--tee", "-pace", "pace-"]) expect(StyleSchema.safeParse({ ...base, code }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, colours: [{ code: "dark-red", name: "Dark red", swatch: "navy" }] }).success).toBe(false);
  });
});

describe("memberPrice", () => {
  it("is optional, and existing styles stay valid", () => {
    expect(StyleSchema.safeParse(base).success).toBe(true);
  });
  it("must be below the MRP", () => {
    expect(StyleSchema.safeParse({ ...base, memberPrice: 2199 }).success).toBe(true);
    expect(StyleSchema.safeParse({ ...base, memberPrice: 2499 }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, memberPrice: 3000 }).success).toBe(false);
    expect(StyleSchema.safeParse({ ...base, memberPrice: 0 }).success).toBe(false);
  });
});
