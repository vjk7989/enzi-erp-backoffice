// E19.1 edges for writeOffOrder (spec §2.3 R12-R15, E19.1 AC 3 and AC 6).
import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import type { FactoryStock } from "./close-out";
import { defaultPlan, type ProductionOrder } from "./order";
import { writeOffOrder, type WriteOffContext, type WriteOffInput } from "./write-off";

const user = (role: Actor["role"], status?: "active" | "inactive"): Actor => ({ id: `u-${role}`, name: role === "founder" ? "Sujith" : role, role, ...(status ? { status } : {}) }) as Actor;
const order = (over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id: "prd7", createdAt: "t", updatedAt: "t", number: "PRD-000007", poId: "po", poLineId: "l", styleId: "s", colourCode: "c", techPackId: "t", techPackVersion: 1,
  fabricBy: "enzi", sizeRatio: [{ size: "M", qty: 10 }], plan: defaultPlan("2026-12-30"), reports: [], lateReasons: {}, status: "in-production",
  history: [{ at: "2026-12-01T10:00:00.000Z", by: "a", text: "raised" }], ...over,
});
/** Loose stock at the factory, from a quantity per material. */
const stock = (qtys: Record<string, number>): FactoryStock[] => Object.entries(qtys).map(([materialId, qty]) => ({ materialId, qty }));
const NAMES: Record<string, string> = { jer: "Single jersey 180 gsm", lbl: "Woven main label" };
const ctxOf = (over: Partial<WriteOffContext> = {}, role: Actor["role"] = "founder"): WriteOffContext => ({
  po: {
    components: [
      { materialId: "jer", qtyPerUnit: 1, uom: "kg" },
      { materialId: "lbl", qtyPerUnit: 1, uom: "pcs" },
    ],
    issues: [{ id: "i", lines: [{ materialId: "jer", qty: 100 }, { materialId: "lbl", qty: 500 }], by: "a", at: "2026-12-08T09:00:00.000Z" }],
  },
  onHandAtFactory: stock({ jer: 100, lbl: 500 }),
  factoryLocationId: "loc-fac",
  placeIds: ["loc-fac", "loc-bhi", "loc-blr"],
  ownerId: "co-in",
  ctx: { user: user(role), at: "2026-12-19T10:00:00.000Z" },
  materialName: (id) => NAMES[id] ?? id,
  ...over,
});
const input = (over: Partial<WriteOffInput> = {}): WriteOffInput => ({ reason: "Style dropped", toLocationId: "loc-bhi", back: [], ...over });
const err = (r: ReturnType<typeof writeOffOrder>) => (r.ok ? "ok" : r.error);
const moves = (r: ReturnType<typeof writeOffOrder>) => {
  if (!r.ok) throw new Error(r.error);
  return r.patch.movements.map((m) => [m.kind, m.skuId, m.locationId, m.qty]);
};
const job = (challan: string, over: Record<string, unknown> = {}) => ({ id: challan, challan, stage: "stitch", jobberId: "x", sentOn: "2026-12-10", qty: 5, rate: 6, receipts: [], by: "a", at: "t", ...over });

describe("R14 refusals and their order", () => {
  it("a sourcing user (who manages production) and an inactive founder are both refused", () => {
    expect(err(writeOffOrder(order(), input(), ctxOf({}, "sourcing")))).toBe("Only the founder can write off work in progress.");
    expect(err(writeOffOrder(order(), input(), ctxOf({ ctx: { user: user("founder", "inactive"), at: "2026-12-19T10:00:00.000Z" } })))).toBe(
      "Only the founder can write off work in progress.",
    );
  });

  it("a closed order names its own number, even when everything else is also wrong", () => {
    const bad = input({ reason: " ", toLocationId: "loc-fac", back: [{ materialId: "zip", qty: -1 }] });
    expect(err(writeOffOrder(order({ status: "closed", jobs: [job("JWC-000002")] }), bad, ctxOf()))).toBe("PRD-000007 is already closed.");
  });

  it("jobs out: every challan with pieces out is named, closed-short and fully received jobs are not", () => {
    const jobs = [
      job("JWC-000002"),
      job("JWC-000003", { closed: { lost: 5, reason: "gone" } }),
      job("JWC-000004", { receipts: [{ on: "2026-12-11", good: 4, rejected: 1, by: "a", at: "t" }] }),
      job("JWC-000005", { receipts: [{ on: "2026-12-11", good: 2, rejected: 0, by: "a", at: "t" }] }),
    ];
    expect(err(writeOffOrder(order({ jobs }), input({ reason: "" }), ctxOf()))).toBe(
      "Pieces are still out with jobbers on JWC-000002, JWC-000005: receive them or close the job short first.",
    );
    expect(writeOffOrder(order({ jobs: jobs.slice(1, 3) }), input(), ctxOf()).ok).toBe(true);
  });

  it.each(["", "   ", "\t\n "])("blank reason %j is refused before the place check", (reason) => {
    expect(err(writeOffOrder(order(), input({ reason, toLocationId: "loc-fac" }), ctxOf()))).toBe("Say why the work in progress is written off.");
  });

  it.each(["loc-fac", " loc-fac ", "loc-nowhere", "LOC-BHI", "   "])("return place %j is refused", (toLocationId) => {
    expect(err(writeOffOrder(order(), input({ toLocationId, back: [{ materialId: "zip", qty: 1 }] }), ctxOf()))).toBe("Choose where the materials go back to.");
  });

  it("a material not on the order is named before a bad number on another row", () => {
    const back = [{ materialId: "jer", qty: -1 }, { materialId: "zip", qty: 1 }];
    expect(err(writeOffOrder(order(), input({ back }), ctxOf()))).toBe("zip is not a material of this order.");
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "zip", qty: 1 }] }), ctxOf({ materialName: undefined })))).toBe("zip is not a material of this order.");
  });

  it.each([-0.001, -100, Number.NaN, Number.NEGATIVE_INFINITY, null as unknown as number, undefined as unknown as number, "40" as unknown as number])(
    "back %j is refused as not a number zero or more, before the too-much check",
    (qty) => {
      const back = [{ materialId: "jer", qty: 999 }, { materialId: "lbl", qty }];
      expect(err(writeOffOrder(order(), input({ back }), ctxOf()))).toBe("Enter what comes back as a number, zero or more.");
    },
  );

  it("back one step above the factory figure is refused with the exact sentence; the figure itself is fine", () => {
    const c = ctxOf({ onHandAtFactory: stock({ jer: 100, lbl: 500 }) });
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 100.001 }] }), c))).toBe(
      "Only 100 kg of Single jersey 180 gsm is at the factory for PRD-000007, so 100.001 kg cannot come back.",
    );
    expect(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 100 }] }), c).ok).toBe(true);
  });

  it("the too-much sentence uses en-IN grouping and the material's own unit", () => {
    const c = ctxOf({
      po: { components: [{ materialId: "lbl", qtyPerUnit: 1, uom: "pcs" }], issues: [{ id: "i", lines: [{ materialId: "lbl", qty: 150_000 }], by: "a", at: "t" }] },
      onHandAtFactory: stock({ lbl: 150_000 }),
    });
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "lbl", qty: 150_001 }] }), c))).toBe(
      "Only 1,50,000 pcs of Woven main label is at the factory for PRD-000007, so 1,50,001 pcs cannot come back.",
    );
  });

  it("two rows for the same material count together against what is at the factory", () => {
    const back = [{ materialId: "jer", qty: 60 }, { materialId: "jer", qty: 50 }];
    expect(err(writeOffOrder(order(), input({ back }), ctxOf()))).toBe(
      "Only 100 kg of Single jersey 180 gsm is at the factory for PRD-000007, so 110 kg cannot come back.",
    );
  });
});

describe("R13 at the factory = min(issued, on hand)", () => {
  it("on hand below issued: the on-hand figure limits back and sets what is written off", () => {
    const c = ctxOf({ onHandAtFactory: stock({ jer: 70, lbl: 500 }) });
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 70.5 }] }), c))).toBe(
      "Only 70 kg of Single jersey 180 gsm is at the factory for PRD-000007, so 70.5 kg cannot come back.",
    );
    expect(moves(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 70 }] }), c))).toEqual([
      ["transfer-out", "jer", "loc-fac", -70],
      ["transfer-in", "jer", "loc-bhi", 70],
      ["consumption", "lbl", "loc-fac", -500],
    ]);
  });

  it("on hand above issued: the issued figure wins (other orders' stock at the factory is not touched)", () => {
    const r = writeOffOrder(order(), input(), ctxOf({ onHandAtFactory: stock({ jer: 1_000, lbl: 9_999 }) }));
    expect(moves(r)).toEqual([
      ["consumption", "jer", "loc-fac", -100],
      ["consumption", "lbl", "loc-fac", -500],
    ]);
  });

  it("nothing on hand (missing key): nothing to move, nothing written, and any back is refused", () => {
    const c = ctxOf({ onHandAtFactory: stock({}) });
    const r = writeOffOrder(order(), input(), c);
    expect(moves(r)).toEqual([]);
    expect(r.ok && r.patch.patch.writeOff!.written.map((w) => w.qty)).toEqual([0, 0]);
    expect(err(writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 1 }] }), c))).toBe(
      "Only 0 kg of Single jersey 180 gsm is at the factory for PRD-000007, so 1 kg cannot come back.",
    );
  });
});

describe("R15 effect", () => {
  it("back = at factory on every material: two transfers each, no consumption row", () => {
    const r = writeOffOrder(order(), input({ toLocationId: "loc-blr", back: [{ materialId: "jer", qty: 100 }, { materialId: "lbl", qty: 500 }] }), ctxOf());
    expect(moves(r)).toEqual([
      ["transfer-out", "jer", "loc-fac", -100],
      ["transfer-in", "jer", "loc-blr", 100],
      ["transfer-out", "lbl", "loc-fac", -500],
      ["transfer-in", "lbl", "loc-blr", 500],
    ]);
  });

  it("back 0 and -0: no transfer, everything written off, and no -0 stored", () => {
    for (const qty of [0, -0]) {
      const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty }] }), ctxOf());
      expect(moves(r).map((m) => m[0])).toEqual(["consumption", "consumption"]);
      if (!r.ok) throw new Error(r.error);
      const w = r.patch.patch.writeOff!;
      for (const x of [...w.back, ...w.written]) expect(Object.is(x.qty, -0), JSON.stringify(x)).toBe(false);
      for (const m of r.patch.movements) expect(Object.is(m.qty, -0)).toBe(false);
    }
  });

  it("decimal issues that do not add up exactly in floating point still leave no consumption when all comes back", () => {
    const c = ctxOf({
      po: { components: [{ materialId: "jer", qtyPerUnit: 1, uom: "kg" }], issues: [{ id: "a", lines: [{ materialId: "jer", qty: 0.1 }], by: "a", at: "t" }, { id: "b", lines: [{ materialId: "jer", qty: 0.2 }], by: "a", at: "t" }] },
      onHandAtFactory: stock({ jer: 0.3 }),
    });
    const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 0.3 }] }), c);
    expect(moves(r).map((m) => m[0])).toEqual(["transfer-out", "transfer-in"]);
  });

  it("every movement carries the order ref, owner, actor and the write-off reason on consumption; transfer-in is ready", () => {
    const r = writeOffOrder(order(), input({ back: [{ materialId: "jer", qty: 40 }] }), ctxOf());
    if (!r.ok) throw new Error(r.error);
    for (const m of r.patch.movements) expect(m).toMatchObject({ refType: "production-order", refId: "prd7", ownerId: "co-in", by: "Sujith", at: "2026-12-19T10:00:00.000Z" });
    expect(r.patch.movements.find((m) => m.kind === "transfer-in")!.state).toBe("ready");
    expect(r.patch.movements.filter((m) => m.kind === "consumption").map((m) => [m.skuId, m.qty, m.reason])).toEqual([
      ["jer", -60, "Written off PRD-000007"],
      ["lbl", -500, "Written off PRD-000007"],
    ]);
  });

  it("the reason and place are stored trimmed; history ends with exactly one full stop", () => {
    const r = writeOffOrder(order(), input({ reason: "  Style dropped.  ", toLocationId: " loc-bhi " }), ctxOf());
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.patch.writeOff).toMatchObject({ reason: "Style dropped.", toLocationId: "loc-bhi" });
    expect(r.patch.patch.history.at(-1)!.text).toBe("Sujith wrote off PRD-000007: Style dropped.");
    expect(r.patch.patch.history).toHaveLength(2);
    expect(r.patch.patch.history[0]!.text).toBe("raised");
  });

  it("the order passed in is not changed", () => {
    const o = order();
    const before = JSON.stringify(o);
    writeOffOrder(o, input({ back: [{ materialId: "jer", qty: 40 }] }), ctxOf());
    expect(JSON.stringify(o)).toBe(before);
  });

  it("a refused write-off returns no patch at all", () => {
    const r = writeOffOrder(order(), input({ reason: "" }), ctxOf());
    expect(r.ok).toBe(false);
    expect("patch" in r).toBe(false);
  });
});
