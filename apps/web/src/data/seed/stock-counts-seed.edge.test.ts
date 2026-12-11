// S2.2.3 edges: the adjustments and counts seed agree with the ledger seed and the access rules (plan S2.2.3, ADR-032).
import { can } from "@enzi/domain/access";
import { AdjustmentSchema, ownerAt } from "@enzi/domain/stock/adjustment";
import { CountSchema, approvalMovements, canCountAt, differencePieces, isComplete, nextCountNumber, unmatchedLines } from "@enzi/domain/stock/count";
import { MovementSchema } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import locations from "./locations.json";
import adjustmentsSeed from "./stock/adjustments.json";
import countsSeed from "./stock/counts.json";
import movements from "./stock/movements.json";
import users from "./users.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const ledger = movements.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const counts = countsSeed.map((c) => CountSchema.parse({ ...c, ...stamp }));
const adjustments = adjustmentsSeed.map((a) => AdjustmentSchema.parse({ ...a, ...stamp }));
const byNumber = (n: string) => counts.find((c) => c.number === n)!;
const user = (id: string) => users.find((u) => u.id === id)!;
const place = (id: string) => locations.find((l) => l.id === id)!;

describe("movement seed stays opening-only (AC: adjustments are records only)", () => {
  it("has no adjustment or count-correction movements", () => {
    expect(new Set(ledger.map((m) => m.kind))).toEqual(new Set(["opening"]));
  });
});

describe("adjustment seed", () => {
  it("is posted only to warehouses and stores", () => {
    for (const a of adjustments) for (const l of a.lines) expect(["warehouse", "store"], `${a.number} ${l.locationId}`).toContain(place(l.locationId).kind);
  });

  it("uses the owner of the pieces already there", () => {
    for (const a of adjustments) for (const l of a.lines) expect(l.ownerId, a.number).toBe(ownerAt(ledger, l, "co-in"));
  });

  it("is posted by head office (stock.adjust: founder, sourcing, finance)", () => {
    for (const a of adjustments) {
      const who = users.find((u) => u.name === a.by);
      expect(who, `${a.number} by ${a.by}`).toBeDefined();
      expect(can(who as never, "stock.adjust"), `${a.number} by ${a.by} (${who?.role})`).toBe(true);
    }
  });

  it("has unique ids and numbers", () => {
    expect(new Set(adjustments.map((a) => a.id)).size).toBe(adjustments.length);
    expect(new Set(adjustments.map((a) => a.number)).size).toBe(adjustments.length);
  });
});

describe("count seed", () => {
  it("has unique ids and numbers, and the next number is CNT-000004", () => {
    expect(new Set(counts.map((c) => c.id)).size).toBe(3);
    expect(nextCountNumber(counts.map((c) => c.number))).toBe("CNT-000004");
  });

  it("every counter may count at the count's place", () => {
    for (const c of counts) expect(canCountAt(user(c.counterId) as never, c.locationId), `${c.number} ${c.counterId}`).toBe(true);
  });

  it("counts only warehouses and stores", () => {
    for (const c of counts) expect(["warehouse", "store"]).toContain(place(c.locationId).kind);
  });

  it("CNT-000001 is a planned Bandra weekly section count: nothing frozen, nothing counted", () => {
    const c = byNumber("CNT-000001");
    expect(c).toMatchObject({ status: "planned", type: "section", locationId: "loc-store-bandra", lines: [] });
    expect(c.frozenAt).toBeUndefined();
    expect(c.submittedAt).toBeUndefined();
    expect(c.decidedAt).toBeUndefined();
  });

  it("CNT-000002 is submitted with a difference, undecided, frozen before it was submitted", () => {
    const c = byNumber("CNT-000002");
    expect(c.status).toBe("submitted");
    expect(isComplete(c)).toBe(true);
    expect(differencePieces(c.lines)).toBeGreaterThan(0);
    expect(c.decidedAt).toBeUndefined();
    expect(c.decidedBy).toBeUndefined();
    expect(c.frozenAt! < c.submittedAt!).toBe(true);
  });

  it("CNT-000003 is approved by someone with stock.adjust, after it was submitted", () => {
    const c = byNumber("CNT-000003");
    expect(c.status).toBe("approved");
    expect(isComplete(c)).toBe(true);
    expect(can(user(c.decidedBy!) as never, "stock.adjust")).toBe(true);
    expect(c.frozenAt! < c.submittedAt!).toBe(true);
    expect(c.submittedAt! <= c.decidedAt!).toBe(true);
  });

  it("CNT-000003 is approved, so each of its differing lines has its count-correction in the ledger", () => {
    // Either the approved count matched everywhere, or its corrections must be in the movement seed.
    const c = byNumber("CNT-000003");
    const want = approvalMovements(c, "x", c.decidedAt!).map((m) => [m.skuId, m.binId, m.qty]);
    const have = ledger.filter((m) => m.kind === "count-correction" && m.refType === "count" && m.refId === c.id).map((m) => [m.skuId, m.binId, m.qty]);
    expect(have, `unmatched lines: ${JSON.stringify(unmatchedLines(c.lines).map((l) => [l.skuId, l.expected, l.counted]))}`).toEqual(want);
  });

  it("no seed count is left half-linked (recount ids point at real counts)", () => {
    for (const c of counts) {
      if (c.parentId) expect(counts.map((x) => x.id)).toContain(c.parentId);
      if (c.recountId) expect(counts.map((x) => x.id)).toContain(c.recountId);
    }
  });
});
