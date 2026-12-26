import { describe, expect, it } from "vitest";

import { PER_GROUP, searchAll, type SearchData } from "./search";

const d = {
  pos: [
    { id: "p1", number: "PO-IN-000212", supplierId: "s1", purpose: "Pace Tee", lines: [{ materialId: "m1" }] },
    { id: "p2", number: "PO-IN-000213", supplierId: "s2", purpose: "Hoodie", lines: [{ materialId: "m2" }] },
  ],
  suppliers: [
    { id: "s1", name: "Shree Textiles Surat", country: "India", kind: "mill" },
    { id: "s2", name: "Metro Trims", country: "India", kind: "trims" },
  ],
  materials: [
    { id: "m1", name: "Single jersey 180 gsm", colour: "Ember", code: "FAB-JER-EMB" },
    { id: "m2", name: "Corozo button", colour: "Bone", code: "TRM-BTN" },
  ],
  requisitions: [{ id: "r1", number: "REQ-000002", reason: "Core jersey for the autumn restock", lines: [{ description: "Single jersey 180 gsm · Ember" }] }],
  rfqs: [{ id: "q1", number: "RFQ-000001", title: "French terry", supplierIds: ["s1"] }],
  samples: [{ id: "x1", number: "SMP-000001", materialId: "m1", supplierId: "s1" }],
} as unknown as SearchData;

const FOUNDER = { role: "founder" as const };
const ids = (q: string) => searchAll(d, q, FOUNDER).map((r) => r.id);

describe("searchAll", () => {
  it("finds an order by number, supplier name or material, and links to it", () => {
    expect(ids("000212")).toEqual(["po-p1"]);
    expect(ids("metro")).toContain("po-p2");
    expect(ids("ember")).toContain("po-p1");
    expect(searchAll(d, "000212", FOUNDER)[0]).toMatchObject({ group: "Orders", href: "/buying/purchase-orders/view?id=p1", sub: "Shree Textiles Surat · Single jersey 180 gsm in Ember" });
  });

  it("finds across every kind of record, grouped in a fixed order", () => {
    const r = searchAll(d, "jersey", FOUNDER);
    expect(r.map((x) => x.group)).toEqual(["Orders", "Materials", "Requisitions", "Samples"]);
  });

  it("matches suppliers, quote requests and samples", () => {
    expect(ids("surat")).toEqual(["po-p1", "sup-s1", "rfq-q1", "smp-x1"]);
    expect(ids("terry")).toEqual(["rfq-q1"]);
    expect(ids("SMP-0")).toEqual(["smp-x1"]);
  });

  it("is case and space tolerant, and empty or unmatched queries give nothing", () => {
    expect(ids("  SHREE ")).toEqual(ids("shree"));
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
    expect(ids("zzzz")).toEqual([]);
  });

  it(`shows at most ${PER_GROUP} per group`, () => {
    const many = { ...d, pos: Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, number: `PO-IN-00000${i}`, supplierId: "s1", purpose: "", lines: [{ materialId: "m1" }] })) } as unknown as SearchData;
    expect(searchAll(many, "PO-IN", FOUNDER).filter((r) => r.group === "Orders")).toHaveLength(PER_GROUP);
  });

  it("finds a corrective action by number, for Making only", () => {
    const withAction = { ...d, actions: [{ id: "ca-1", number: "CA-000001", status: "done", problem: "Broken needle" }] } as unknown as SearchData;
    expect(searchAll(withAction, "CA-000001", FOUNDER)).toEqual([{ id: "ca-ca-1", group: "Corrective actions", label: "CA-000001", sub: "Done, to check · Broken needle", href: "/making/actions/view?id=ca-1" }]);
    expect(searchAll(withAction, "CA-000001", { role: "finance" })).toEqual([]);
  });
});
