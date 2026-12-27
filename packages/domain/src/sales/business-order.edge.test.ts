// E25.5 edge cases: business orders (R4 to R6, "Who may do it", the 100 / 82 / 2 example). Amounts worked out by hand from the epic.
import { describe, expect, it } from "vitest";
import { USER_ROLES } from "../index";
import type { Movement, NewMovement } from "../stock/ledger";
import { onHand } from "../stock/ledger";
import { BusinessOrderSchema, businessOrderStatus, cancelRest, newBusinessOrder, type BusinessOrder } from "./business-order";
import { reserve } from "./order";

const AT = "2026-12-27T10:00:00.000Z";
type Role = (typeof USER_ROLES)[number];
const as = (role: Role) => ({ user: { id: `usr-${role}`, name: "Asha", role, status: "active" as const }, at: AT, id: "bo-1", number: "BO-000001" });
const FOUNDER = as("founder");
const customer = { id: "bc-1", name: "Sample Traders", active: true };
const PLACE = { locationId: "loc-bhiwandi", ownerId: "co-in" };

let n = 0;
const stored = (rows: readonly NewMovement[]) => rows.map((m) => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT }) as Movement);
/** Ready pieces per bin; "" is stock without a bin. */
const readyIn = (skuId: string, bins: Record<string, number>) =>
  stored(Object.entries(bins).map(([binId, qty]) => ({ ...PLACE, at: AT, by: "seed", kind: "opening", state: "ready", skuId, qty, ...(binId ? { binId } : {}) }) as NewMovement));
const inBin = (ledger: readonly Movement[], state: "ready" | "reserved", binId: string) => onHand(ledger.filter((m) => (m.binId ?? "") === binId), { ...PLACE, state });

const make = (lines = [{ skuId: "a", qty: 100, unitPrice: 800 }]): BusinessOrder => {
  const made = newBusinessOrder({ customer, lines }, FOUNDER);
  if (!made.ok) throw new Error(made.error);
  return made.order;
};
const withLines = (...patches: Partial<BusinessOrder["lines"][number]>[]): BusinessOrder => {
  const o = make(patches.map((_, i) => ({ skuId: `s${i}`, qty: 100, unitPrice: 800 })));
  return { ...o, lines: o.lines.map((l, i) => ({ ...l, ...patches[i] })) };
};

describe("the example of the epic", () => {
  it("100 ordered, 82 ready, 2 kept back: 80 set aside and 20 waiting; after 80 delivered, cancelling 20 closes it as delivered", () => {
    const order = make();
    const ledger = readyIn("a", { "": 82 });
    const step = reserve(order, ledger, { at: AT, by: "Asha" });
    if (!step.ok) throw new Error(step.error);
    expect(step.patch.lines[0]).toMatchObject({ qty: 100, reservedQty: 80, shippedQty: 0, cancelledQty: 0 });
    const after = [...ledger, ...stored(step.movements)];
    expect(onHand(after, { ...PLACE, state: "ready" })).toBe(2);
    expect(onHand(after, { ...PLACE, state: "reserved" })).toBe(80);
    expect(step.movements.every((m) => m.refType === "sales-order" && m.refId === "bo-1")).toBe(true);

    const delivered = { ...order, lines: [{ ...step.patch.lines[0]!, reservedQty: 0, shippedQty: 80 }] };
    expect(businessOrderStatus(delivered)).toBe("part-delivered");
    const rest = cancelRest(delivered, [{ line: 0, qty: 20 }], after, FOUNDER);
    if (!rest.ok) throw new Error(rest.error);
    expect(rest.movements).toEqual([]);
    expect(rest.patch.lines).toEqual([{ skuId: "a", qty: 100, unitPrice: 800, reservedQty: 0, shippedQty: 80, cancelledQty: 20, returnedQty: 0 }]);
    expect(businessOrderStatus(rest.patch)).toBe("delivered");
  });
});

describe("businessOrderStatus", () => {
  it.each([
    ["nothing sent, one line cancelled", [{ cancelledQty: 100 }, {}], "open"],
    ["set aside in full is still open", [{ reservedQty: 100 }], "open"],
    ["one piece sent", [{ shippedQty: 1 }, {}], "part-delivered"],
    ["one line sent, the other untouched", [{ shippedQty: 100 }, {}], "part-delivered"],
    ["one line sent, the other cancelled", [{ shippedQty: 100 }, { cancelledQty: 100 }], "delivered"],
    ["one piece short of sent", [{ shippedQty: 80, cancelledQty: 19 }], "part-delivered"],
    ["everything cancelled", [{ cancelledQty: 100 }, { cancelledQty: 100 }], "cancelled"],
    ["sent and all of it came back", [{ shippedQty: 100, returnedQty: 100 }], "delivered"],
  ] as const)("%s", (_what, patches, status) => {
    expect(businessOrderStatus(withLines(...patches))).toBe(status);
  });
});

describe("newBusinessOrder", () => {
  it("only the founder and customer service take an order", () => {
    const allowed = USER_ROLES.filter((r) => newBusinessOrder({ customer, lines: [{ skuId: "a", qty: 1, unitPrice: 1 }] }, as(r)).ok);
    expect([...allowed].sort()).toEqual(["founder", "support"]);
  });

  it("takes 1 paisa and 1 piece, and refuses anything below or finer, without lines, or the same SKU further down", () => {
    const line = { skuId: "a", qty: 1, unitPrice: 0.01 };
    const ok = (lines: (typeof line)[]) => newBusinessOrder({ customer, lines }, FOUNDER).ok;
    expect(ok([line])).toBe(true);
    for (const unitPrice of [0, -800, 0.009, 799.995, Infinity]) expect(ok([{ ...line, unitPrice }]), `price ${unitPrice}`).toBe(false);
    for (const qty of [0, -1, 1.5, NaN, Infinity]) expect(ok([{ ...line, qty }]), `pieces ${qty}`).toBe(false);
    expect(ok([])).toBe(false);
    expect(ok([line, { ...line, skuId: "b" }, line])).toBe(false);
    expect(ok([line, { ...line, skuId: "b", qty: 0 }])).toBe(false);
  });

  it("makes a valid order with nothing set aside; a blank order number is left out and a typed one trimmed", () => {
    const lines = [{ skuId: "a", qty: 3, unitPrice: 799.5 }];
    const blank = newBusinessOrder({ customer, lines, poRef: "   " }, FOUNDER);
    const typed = newBusinessOrder({ customer, lines, poRef: " PO/77 " }, FOUNDER);
    if (!blank.ok || !typed.ok) throw new Error("refused");
    expect("poRef" in blank.order).toBe(false);
    expect(typed.order.poRef).toBe("PO/77");
    expect(BusinessOrderSchema.parse(blank.order)).toMatchObject({ number: "BO-000001", customerId: "bc-1", deliveries: [], lines: [{ qty: 3, unitPrice: 799.5, reservedQty: 0, shippedQty: 0 }] });
  });
});

describe("cancelRest", () => {
  it("cancels waiting pieces first on a part delivered line, then gives set aside ones back: unbinned first, then by bin code", () => {
    // 100 ordered, 20 delivered, 60 set aside (10 unbinned, 30 in A, 20 in B), 20 waiting
    const ready = readyIn("s0", { "B-01-01": 22, "A-01-01": 30, "": 10 });
    const taken = reserve({ id: "bo-1", lines: withLines({ qty: 60 }).lines }, ready, { at: AT, by: "Asha" });
    if (!taken.ok) throw new Error(taken.error);
    const ledger = [...ready, ...stored(taken.movements)];
    expect(["", "A-01-01", "B-01-01"].map((b) => inBin(ledger, "reserved", b))).toEqual([10, 30, 20]);

    const order = withLines({ shippedQty: 20, reservedQty: 60 });
    const step = cancelRest(order, [{ line: 0, qty: 45 }], ledger, FOUNDER); // 20 waiting + 25 set aside
    if (!step.ok) throw new Error(step.error);
    expect(step.patch.lines[0]).toMatchObject({ qty: 100, shippedQty: 20, reservedQty: 35, cancelledQty: 45 });
    const after = [...ledger, ...stored(step.movements)];
    expect(["", "A-01-01", "B-01-01"].map((b) => inBin(after, "ready", b))).toEqual([10, 15, 2]);
    expect(["", "A-01-01", "B-01-01"].map((b) => inBin(after, "reserved", b))).toEqual([0, 15, 20]);
    expect(order.lines[0]).toMatchObject({ reservedQty: 60, cancelledQty: 0 }); // the stored order is not touched
  });

  it("refuses more than is not delivered, a delivered line, pieces that are not whole, an unknown line and an empty choice", () => {
    const order = withLines({ shippedQty: 80 }, { shippedQty: 100 });
    const refused = (cancels: { line: number; qty: number }[]) => !cancelRest(order, cancels, [], FOUNDER).ok;
    expect(refused([{ line: 0, qty: 20 }])).toBe(false);
    expect(refused([{ line: 0, qty: 21 }])).toBe(true);
    expect(refused([{ line: 0, qty: 12 }, { line: 0, qty: 9 }])).toBe(true); // 21 in two parts
    expect(refused([{ line: 1, qty: 1 }])).toBe(true);
    for (const qty of [0, -5, 1.5, NaN]) expect(refused([{ line: 0, qty }]), `${qty}`).toBe(true);
    expect(refused([{ line: 2, qty: 1 }])).toBe(true);
    expect(refused([])).toBe(true);
  });

  it("only the founder and customer service cancel", () => {
    const allowed = USER_ROLES.filter((r) => cancelRest(withLines({}), [{ line: 0, qty: 1 }], [], as(r)).ok);
    expect([...allowed].sort()).toEqual(["founder", "support"]);
  });
});
