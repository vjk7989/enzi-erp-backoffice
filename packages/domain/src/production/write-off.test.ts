import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import { defaultPlan, ProductionOrderSchema, type ProductionOrder } from "./order";
import { writeOffOrder, type WriteOffContext, type WriteOffInput } from "./write-off";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role === "founder" ? "Sujith" : role, role });
const order = (over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id: "prd5", createdAt: "t", updatedAt: "t", number: "PRD-000005", poId: "po", poLineId: "l", styleId: "s", colourCode: "c", techPackId: "t", techPackVersion: 1,
  fabricBy: "enzi", sizeRatio: [{ size: "M", qty: 10 }], plan: defaultPlan("2026-12-30"), reports: [], lateReasons: {}, status: "in-production", history: [], ...over,
});
const ctxOf = (role: Actor["role"] = "founder", over: Partial<WriteOffContext> = {}): WriteOffContext => ({
  po: {
    components: [{ materialId: "jer", qtyPerUnit: 1, uom: "kg" }],
    issues: [{ id: "i", lines: [{ materialId: "jer", qty: 100 }], by: "a", at: "2026-12-08T09:00:00.000Z" }],
  },
  onHandAtFactory: [{ materialId: "jer", qty: 100 }],
  factoryLocationId: "loc-fac",
  placeIds: ["loc-fac", "loc-bhi"],
  ownerId: "co-in",
  ctx: { user: user(role), at: "2026-12-19T10:00:00.000Z" },
  materialName: (id) => (id === "jer" ? "Single jersey 180 gsm" : id),
  ...over,
});
const input = (over: Partial<WriteOffInput> = {}): WriteOffInput => ({ reason: "Style dropped", toLocationId: "loc-bhi", back: [{ materialId: "jer", qty: 40 }], ...over });
const err = (r: ReturnType<typeof writeOffOrder>) => (r.ok ? "ok" : r.error);

describe("writeOffOrder", () => {
  it("40 back, 60 written off: two transfer rows and one consumption of 60", () => {
    const r = writeOffOrder(order(), input(), ctxOf());
    if (!r.ok) throw new Error(r.error);
    const m = r.patch.movements;
    expect(m.map((x) => [x.kind, x.locationId, x.qty, x.state])).toEqual([
      ["transfer-out", "loc-fac", -40, "ready"],
      ["transfer-in", "loc-bhi", 40, "ready"],
      ["consumption", "loc-fac", -60, "ready"],
    ]);
    expect(m.every((x) => x.refType === "production-order" && x.refId === "prd5" && x.ownerId === "co-in")).toBe(true);
    expect(m[2]!.reason).toBe("Written off PRD-000005");
    expect(r.patch.patch).toMatchObject({
      status: "closed",
      writeOff: { reason: "Style dropped", toLocationId: "loc-bhi", back: [{ materialId: "jer", qty: 40 }], written: [{ materialId: "jer", qty: 60 }], by: "Sujith", at: "2026-12-19T10:00:00.000Z" },
    });
    expect(r.patch.patch.history.at(-1)!.text).toBe("Sujith wrote off PRD-000005: Style dropped.");
    expect(ProductionOrderSchema.safeParse({ ...order(), ...r.patch.patch }).success).toBe(true);
  });

  it("back = at factory leaves no consumption row", () => {
    const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 100 }] }), ctxOf());
    expect(r.ok && r.patch.movements.map((x) => x.kind)).toEqual(["transfer-out", "transfer-in"]);
  });

  it("back 0 (or left out) writes everything off with no transfer", () => {
    for (const back of [[{ materialId: "jer", qty: 0 }], []]) {
      const r = writeOffOrder(order(), input({ back }), ctxOf());
      expect(r.ok && r.patch.movements.map((x) => [x.kind, x.qty])).toEqual([["consumption", -100]]);
    }
  });

  it("on hand below issued: the smaller wins", () => {
    const c = ctxOf("founder", { onHandAtFactory: [{ materialId: "jer", qty: 70 }] });
    const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 10 }] }), c);
    expect(r.ok && r.patch.movements.map((x) => x.qty)).toEqual([-10, 10, -60]);
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 71 }] }), c))).toBe(
      "Only 70 kg of Single jersey 180 gsm is at the factory for PRD-000005, so 71 kg cannot come back.",
    );
  });

  it("refuses in the order of R14", () => {
    expect(err(writeOffOrder(order(), input(), ctxOf("sourcing")))).toBe("Only the founder can write off work in progress.");
    expect(err(writeOffOrder(order({ status: "closed" }), input(), ctxOf("sourcing")))).toBe("Only the founder can write off work in progress.");
    expect(err(writeOffOrder(order({ status: "closed" }), input({ reason: "" }), ctxOf()))).toBe("PRD-000005 is already closed.");
    const job = { id: "j", challan: "JWC-000002", stage: "stitch", jobberId: "x", sentOn: "2026-12-10", qty: 5, rate: 6, receipts: [], by: "a", at: "t" };
    expect(err(writeOffOrder(order({ jobs: [job] }), input({ reason: " " }), ctxOf()))).toBe(
      "Pieces are still out with jobbers on JWC-000002: receive them or close the job short first.",
    );
    expect(err(writeOffOrder(order(), input({ reason: "  ", toLocationId: "" }), ctxOf()))).toBe("Say why the work in progress is written off.");
  });

  it("refuses an unknown place and the factory's own", () => {
    for (const toLocationId of ["", "loc-x", "loc-fac"]) expect(err(writeOffOrder(order(), input({ toLocationId }), ctxOf()))).toBe("Choose where the materials go back to.");
  });

  it("refuses a material that is not on the order", () => {
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "zip", qty: 1 }] }), ctxOf()))).toBe("zip is not a material of this order.");
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, "3" as unknown as number])("refuses back %j", (qty) => {
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty }] }), ctxOf()))).toBe("Enter what comes back as a number, zero or more.");
  });

  it("refuses back above what is at the factory with the exact sentence", () => {
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 101 }] }), ctxOf()))).toBe(
      "Only 100 kg of Single jersey 180 gsm is at the factory for PRD-000005, so 101 kg cannot come back.",
    );
  });

  it("a planned order with no jobs can be written off", () => {
    expect(writeOffOrder(order({ status: "planned" }), input(), ctxOf()).ok).toBe(true);
  });
});

describe("writeOffOrder by roll", () => {
  it("brings back from the roll first, loose at our place, and writes off the rest", () => {
    const onHandAtFactory = [{ materialId: "jer", lotId: "R1", qty: 70 }, { materialId: "jer", qty: 30 }];
    const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 40 }] }), ctxOf("founder", { onHandAtFactory }));
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.movements.map((m) => [m.kind, m.lotId, m.qty])).toEqual([
      ["transfer-out", "R1", -40],
      ["transfer-in", undefined, 40],
      ["consumption", "R1", -30],
      ["consumption", undefined, -30],
    ]);
  });
});
