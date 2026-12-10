import { StyleSchema, parseSkuId, skusOf, type Style } from "@enzi/domain/product/style";
import seed from "@/src/data/seed/stock/styles.json";

const styles = seed.map((s) => ({ ...s, createdAt: "x", updatedAt: "x" })) as Style[];
const LEDGER_ID = /^sku-[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]+-(xs|s|m|l|xl|xxl)$/;
const DISPLAY = /^ENZ-SS27-[A-Z0-9]+(-[A-Z0-9]+)*-[A-Z0-9]+-(XS|S|M|L|XL|XXL)$/;

describe("styles seed edges", () => {
  it("every seed row passes the schema", () => {
    for (const s of styles) expect(StyleSchema.safeParse(s).success, s.code).toBe(true);
  });

  it("codes, ids and names are unique", () => {
    for (const key of ["id", "code", "name"] as const) {
      const values = styles.map((s) => s[key]);
      expect(new Set(values).size, key).toBe(values.length);
    }
    const lower = styles.map((s) => s.code.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });

  it.each([
    ["pace-tee", ["ember", "bone", "charcoal"], 2499],
    ["shift-hoodie", ["bone", "ember"], 4499],
    ["flex-jogger", ["sage", "charcoal"], 3299],
    ["base-layer", ["navy"], 2799],
    ["drift-crew", ["stone"], 3799],
  ] as const)("console style %s has exactly its colours and MRP", (code, colours, mrp) => {
    const s = styles.find((x) => x.code === code);
    expect(s).toBeDefined();
    expect(s!.colours.map((c) => c.code)).toEqual(colours);
    expect(s!.mrp).toBe(mrp);
  });

  it("MRP and cost are positive and cost is below MRP for every style", () => {
    const bad = styles.filter((s) => !(s.mrp > 0 && s.cost > 0 && s.cost < s.mrp)).map((s) => s.code);
    expect(bad).toEqual([]);
  });

  it("every SKU id matches the ledger contract and round-trips through parseSkuId", () => {
    for (const s of styles) {
      for (const sku of skusOf(s)) {
        expect(sku.id).toMatch(LEDGER_ID);
        expect(sku.id).toBe(sku.id.toLowerCase());
        expect(parseSkuId(sku.id)).toEqual({ styleCode: s.code, colourCode: sku.colour.code, size: sku.size });
        expect(sku.code).toMatch(DISPLAY);
        expect(sku.code).toBe(`ENZ-SS27-${s.code.toUpperCase()}-${sku.colour.code.toUpperCase()}-${sku.size}`);
      }
    }
  });

  it("SKU ids are unique across the whole seed", () => {
    const ids = styles.flatMap(skusOf).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("Pace Tee Ember XS has the agreed id and display code", () => {
    const sku = skusOf(styles.find((s) => s.code === "pace-tee")!).find((k) => k.colour.code === "ember" && k.size === "XS")!;
    expect(sku.id).toBe("sku-pace-tee-ember-xs");
    expect(sku.code).toBe("ENZ-SS27-PACE-TEE-EMBER-XS");
  });

  it("at least one discontinued style exists and still has SKUs", () => {
    const gone = styles.filter((s) => s.status === "discontinued");
    expect(gone.length).toBeGreaterThan(0);
    for (const s of gone) expect(skusOf(s).length).toBeGreaterThan(0);
  });
});
