import { describe, expect, it } from "vitest";

import { PER_GROUP, searchAll, type SearchData } from "./search";

/** These tests are about matching, so they search as an active founder. */
const FOUNDER = { role: "founder" as const, status: "active" as const };

const d = {
  pos: [
    { id: "p1", number: "PO-IN-000212", supplierId: "s1", purpose: "Pace Tee", lines: [{ materialId: "m1" }] },
    { id: "p2", number: "PO-IN-000213", supplierId: "s2", purpose: "Hoodie (bone)", lines: [{ materialId: "m2" }] },
  ],
  suppliers: [
    { id: "s1", name: "Shree Textiles Surat", country: "India", kind: "mill" },
    { id: "s2", name: "Metro Trims", country: "India", kind: "trims" },
    { id: "s3", name: "Tessitura Comò", country: "Italy", kind: "mill" },
  ],
  materials: [
    { id: "m1", name: "Single jersey 180 gsm", colour: "Ember", code: "FAB-JER-EMB" },
    { id: "m2", name: "Corozo button", colour: "Bone", code: "TRM-BTN" },
    { id: "m3", name: "Crêpe de chine", colour: undefined, code: "FAB-CRP" },
  ],
  requisitions: [{ id: "r1", number: "REQ-000002", reason: "Core jersey for the autumn restock", lines: [{ description: "Single jersey 180 gsm · Ember" }] }],
  rfqs: [{ id: "q1", number: "RFQ-000001", title: "French terry", supplierIds: ["s1"] }],
  samples: [{ id: "x1", number: "SMP-000001", materialId: "m1", supplierId: "s1" }],
} as unknown as SearchData;

const ids = (q: string, data = d) => searchAll(data, q, FOUNDER).map((r) => r.id);

describe("searchAll edges", () => {
  it("a null user gets nothing, even for a query that matches", () => {
    expect(searchAll(d, "jersey", null)).toEqual([]);
  });

  it("empty data with any query gives nothing", () => {
    const none = { pos: [], suppliers: [], materials: [], requisitions: [], rfqs: [], samples: [] } as SearchData;
    expect(searchAll(none, "jersey", FOUNDER)).toEqual([]);
  });

  it("empty, whitespace, tab and newline queries give nothing", () => {
    for (const q of ["", " ", "   ", "\t", "\n "]) expect(ids(q)).toEqual([]);
  });

  it("is case-insensitive in both directions", () => {
    expect(ids("METRO TRIMS")).toEqual(ids("metro trims"));
    expect(ids("mEtRo")).toContain("sup-s2");
  });

  it("is diacritic-insensitive: 'como' finds Comò, 'crepe' finds Crêpe", () => {
    expect(ids("como")).toContain("sup-s3");
    expect(ids("crepe")).toContain("mat-m3");
  });

  it("an accented query still finds the accented name", () => {
    expect(ids("comò")).toContain("sup-s3");
  });

  it.each([".*", "(", ")", "[", "\\", "+", "?", "^", "$", "|", "{1}"])("the special-regex query %j does not crash", (q) => {
    expect(() => searchAll(d, q, FOUNDER)).not.toThrow();
  });

  it("regex characters are matched literally", () => {
    expect(ids(".*")).toEqual([]);
    expect(ids("(bone)")).toEqual(["po-p2"]);
  });

  it("no results for a query that matches nothing", () => {
    expect(ids("zzzz-no-such-thing")).toEqual([]);
  });

  it("an order with no lines can be found and does not crash", () => {
    const draft = { ...d, pos: [{ id: "p9", number: "PO-IN-000999", supplierId: "s1", purpose: "", lines: [] }] } as unknown as SearchData;
    expect(() => searchAll(draft, "000999", FOUNDER)).not.toThrow();
    expect(ids("000999", draft)).toEqual(["po-p9"]);
  });

  it("a material with no colour reads its name alone, without 'in undefined'", () => {
    const [r] = searchAll(d, "FAB-CRP", FOUNDER);
    expect(r.label).toBe("Crêpe de chine");
  });

  it("an order whose supplier is gone still lists, without 'undefined'", () => {
    const orphan = { ...d, pos: [{ id: "p8", number: "PO-IN-000888", supplierId: "gone", purpose: "", lines: [{ materialId: "gone" }] }] } as unknown as SearchData;
    const [r] = searchAll(orphan, "000888", FOUNDER);
    expect(r.sub).not.toMatch(/undefined/);
  });
});

describe("at most five per group", () => {
  const many = (n: number) =>
    ({
      pos: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, number: `PO-IN-X${i}`, supplierId: "s", purpose: "x", lines: [{ materialId: "m" }] })),
      suppliers: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `X supplier ${i}`, country: "India", kind: "mill" })),
      materials: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `X material ${i}`, code: `C${i}` })),
      requisitions: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, number: `REQ-X${i}`, reason: "x", lines: [] })),
      rfqs: Array.from({ length: n }, (_, i) => ({ id: `q${i}`, number: `RFQ-X${i}`, title: "x", supplierIds: [] })),
      samples: Array.from({ length: n }, (_, i) => ({ id: `x${i}`, number: `SMP-X${i}`, materialId: "m", supplierId: "s" })),
    }) as unknown as SearchData;

  const perGroup = (r: ReturnType<typeof searchAll>) => r.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x.group]: (acc[x.group] ?? 0) + 1 }), {});

  it("exactly five of each group when there are six", () => {
    const counts = perGroup(searchAll(many(6), "x", FOUNDER));
    expect(Object.keys(counts)).toHaveLength(6);
    for (const n of Object.values(counts)) expect(n).toBe(PER_GROUP);
  });

  it("all of them when there are exactly five, and four when there are four", () => {
    for (const n of Object.values(perGroup(searchAll(many(5), "x", FOUNDER)))) expect(n).toBe(5);
    for (const n of Object.values(perGroup(searchAll(many(4), "x", FOUNDER)))) expect(n).toBe(4);
  });

  it("groups stay contiguous so each heading appears once", () => {
    const groups = searchAll(many(6), "x", FOUNDER).map((r) => r.group);
    const seen = groups.filter((g, i) => i === 0 || groups[i - 1] !== g);
    expect(new Set(seen).size).toBe(seen.length);
  });
});
