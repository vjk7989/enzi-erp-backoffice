// E25.10 edge cases: goods back from one delivery (R15, "Who may do it"). Expected values worked out by hand from the epic.
import { describe, expect, it } from "vitest";
import { USER_ROLES } from "../index";
import { onHand, type Movement, type NewMovement, type StockState } from "../stock/ledger";
import { BusinessOrderSchema, businessOrderStatus, cancelRest, planReturn, type BusinessOrder, type Delivery } from "./business-order";
import { waitingQty } from "./order";

const AT = "2026-12-24T10:00:00.000Z";
type Role = (typeof USER_ROLES)[number];
const as = (role: Role) => ({ id: `usr-${role}`, name: "Asha", role, status: "active" as const });
const PLACE = { locationId: "loc-bhiwandi", ownerId: "co-in" };

let n = 0;
const stored = (rows: readonly NewMovement[]) => rows.map((m) => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT }) as Movement);
const has = (ledger: readonly Movement[], skuId: string, state: StockState) => onHand(ledger, { ...PLACE, skuId, state });

const line = (skuId: string, over: Partial<BusinessOrder["lines"][number]> = {}) => ({ skuId, qty: 100, unitPrice: 800, reservedQty: 0, shippedQty: 100, cancelledQty: 0, returnedQty: 0, ...over });
const delivery = (no: number, lines: Delivery["lines"], returns: Delivery["returns"] = []): Delivery => ({ id: `BO-000001-${no}`, on: "2026-12-19", lines, invoiceId: `tin-${no}`, returns });
const earlier = (no: number, skuId: string, qty: number) => ({ id: `BO-000001-1-R${no}`, on: "2026-12-20", lines: [{ skuId, qty, good: true }], creditNoteId: `cn-${no}` });
const order = (over: Partial<BusinessOrder> = {}): BusinessOrder =>
  BusinessOrderSchema.parse({ id: "bo-1", createdAt: AT, updatedAt: AT, number: "BO-000001", customerId: "bc-1", lines: [line("a"), line("b")], deliveries: [delivery(1, [{ skuId: "a", qty: 100 }, { skuId: "b", qty: 100 }])], history: [], ...over });

type Lines = Parameters<typeof planReturn>[2];
const plan = (o: BusinessOrder, lines: Lines, { id = "BO-000001-1", note = "", ledger = [] as readonly Movement[], role = "founder" as Role, at = AT } = {}) => planReturn(o, id, lines, note, { ledger, at, by: as(role) });
const ok = (r: ReturnType<typeof planReturn>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("stock of goods back", () => {
  it("good pieces end ready and damaged ones rejected, nothing waits for inspection, all under the return's own reference", () => {
    const r = ok(plan(order(), [{ skuId: "a", qty: 7, good: true }, { skuId: "b", qty: 3, good: false }], { note: "  Torn seams " }));
    const after = stored(r.movements);
    expect(["ready", "rejected", "awaiting-inspection"].map((s) => has(after, "a", s as StockState))).toEqual([7, 0, 0]);
    expect(["ready", "rejected", "awaiting-inspection"].map((s) => has(after, "b", s as StockState))).toEqual([0, 3, 0]);
    expect(after.every((m) => m.refType === "business-return" && m.refId === "BO-000001-1-R1")).toBe(true);
    expect(after.filter((m) => m.kind === "sale-return").map((m) => [m.skuId, m.qty])).toEqual([["a", 7], ["b", 3]]);
    expect(after.find((m) => m.state === "rejected")!.reason).toBe("Torn seams");
    expect(after.filter((m) => m.skuId === "a").every((m) => m.reason === undefined)).toBe(true);
    expect(r.ret.lines).toEqual([{ skuId: "a", qty: 7, good: true }, { skuId: "b", qty: 3, good: false }]);
  });

  it("a damaged piece without a note, or with only spaces, is taken with a standard text", () => {
    for (const note of ["", "   "]) {
      const rejected = ok(plan(order(), [{ skuId: "a", qty: 1, good: false }], { note })).movements.find((m) => m.state === "rejected")!;
      expect(rejected.reason?.trim()).toBeTruthy();
    }
  });

  it("stock already booked by a half save is not moved again, and only the same good and damaged pieces finish it", () => {
    const first: Lines = [{ skuId: "a", qty: 2, good: true }, { skuId: "b", qty: 2, good: false }];
    const ledger = stored(ok(plan(order(), first)).movements);
    expect(ok(plan(order(), first, { ledger })).movements).toEqual([]);
    expect(ok(plan(order(), [first[1]!, first[0]!], { ledger })).movements).toEqual([]);
    expect(plan(order(), first.map((l) => ({ ...l, good: !l.good })), { ledger }).ok).toBe(false);
    expect(plan(order(), first.map((l) => ({ ...l, good: true })), { ledger }).ok).toBe(false);
  });
});

describe("how much can come back", () => {
  it("delivered less earlier returns: of 100 with 60 and 30 back, 10 more are taken and 11 refused", () => {
    const o = order({ lines: [line("a", { returnedQty: 90 })], deliveries: [delivery(1, [{ skuId: "a", qty: 100 }], [earlier(1, "a", 60), earlier(2, "a", 30)])] });
    expect(plan(o, [{ skuId: "a", qty: 11, good: true }]).ok).toBe(false);
    const r = ok(plan(o, [{ skuId: "a", qty: 10, good: true }]));
    expect(r.ret.id).toBe("BO-000001-1-R3");
    expect(r.patch.lines[0]!.returnedQty).toBe(100);
  });

  it("counts each delivery alone: a full return of the first leaves all 40 of the second, and never 41", () => {
    const o = order({ lines: [line("a", { returnedQty: 60 })], deliveries: [delivery(1, [{ skuId: "a", qty: 60 }], [earlier(1, "a", 60)]), delivery(2, [{ skuId: "a", qty: 40 }])] });
    expect(plan(o, [{ skuId: "a", qty: 1, good: true }]).ok).toBe(false);
    expect(plan(o, [{ skuId: "a", qty: 41, good: true }], { id: "BO-000001-2" }).ok).toBe(false);
    expect(ok(plan(o, [{ skuId: "a", qty: 40, good: true }], { id: "BO-000001-2" })).ret.id).toBe("BO-000001-2-R1");
  });

  it.each<[string, Lines, string?]>([
    ["no pieces", []],
    ["zero", [{ skuId: "a", qty: 0, good: true }]],
    ["below zero", [{ skuId: "a", qty: -1, good: true }]],
    ["half a piece", [{ skuId: "a", qty: 1.5, good: true }]],
    ["not a number", [{ skuId: "a", qty: Number.NaN, good: true }]],
    ["the same SKU as good and as damaged", [{ skuId: "a", qty: 1, good: true }, { skuId: "a", qty: 1, good: false }]],
    ["a SKU that is not on the order", [{ skuId: "z", qty: 1, good: true }]],
    ["a SKU of the order that was not on this delivery", [{ skuId: "b", qty: 1, good: true }], "BO-000001-2"],
    ["one right line and one line over", [{ skuId: "a", qty: 1, good: true }, { skuId: "b", qty: 101, good: true }]],
    ["an unknown delivery", [{ skuId: "a", qty: 1, good: true }], "BO-000001-9"],
  ])("refuses %s", (_what, lines, id) => {
    const o = order({ deliveries: [...order().deliveries, delivery(2, [{ skuId: "a", qty: 5 }])] });
    const r = plan(o, lines, { id });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/\S/) });
  });
});

describe("the order after goods back", () => {
  it("shows them as back, stays delivered, waits for nothing and has nothing to cancel, even when all came back", () => {
    const before = order();
    const copy = structuredClone(before);
    const r = ok(plan(before, [{ skuId: "a", qty: 100, good: true }, { skuId: "b", qty: 100, good: false }]));
    expect(before).toEqual(copy);
    expect(r.patch.lines.map((l) => [l.qty, l.shippedQty, l.returnedQty, l.cancelledQty, waitingQty(l)])).toEqual([[100, 100, 100, 0, 0], [100, 100, 100, 0, 0]]);
    expect(businessOrderStatus(r.patch)).toBe("delivered");
    expect(cancelRest({ id: "bo-1", lines: r.patch.lines }, [{ line: 0, qty: 1 }], [], { user: as("founder"), at: AT }).ok).toBe(false);
  });

  it("leaves the 40 pieces not delivered as they were on a part delivered line", () => {
    const o = order({ lines: [line("a", { shippedQty: 60, reservedQty: 25 })], deliveries: [delivery(1, [{ skuId: "a", qty: 60 }])] });
    const { patch } = ok(plan(o, [{ skuId: "a", qty: 10, good: true }]));
    expect(patch.lines[0]).toMatchObject({ shippedQty: 60, returnedQty: 10, reservedQty: 25, cancelledQty: 0 });
    expect(waitingQty(patch.lines[0]!)).toBe(15);
    expect(businessOrderStatus(patch)).toBe("part-delivered");
  });

  it("is dated by the day in India: 00:15 on 25 December is not the 24th", () => {
    expect(ok(plan(order(), [{ skuId: "a", qty: 1, good: true }], { at: "2026-12-24T18:45:00.000Z" })).ret.on).toBe("2026-12-25");
  });

  it("only the founder and customer service take goods back", () => {
    expect(USER_ROLES.filter((role) => plan(order(), [{ skuId: "a", qty: 1, good: true }], { role }).ok).sort()).toEqual(["founder", "support"]);
  });
});
