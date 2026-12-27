// E25.8 edge cases: planDelivery (R6, R9, R10, "Who may do it"). Amounts worked out by hand from section 4 of the epic; money in paise.
import { describe, expect, it } from "vitest";
import { USER_ROLES } from "../index";
import type { Movement, NewMovement } from "../stock/ledger";
import { onHand } from "../stock/ledger";
import { newBusinessOrder, planDelivery, type BusinessOrder } from "./business-order";
import { reserve } from "./order";

const AT = "2026-12-19T10:00:00.000Z";
type Role = (typeof USER_ROLES)[number];
const as = (role: Role) => ({ id: `usr-${role}`, name: "Asha", role, status: "active" as const });
const PLACE = { locationId: "loc-bhiwandi", ownerId: "co-in" };
const SAMPLE = { name: "Sample Traders", creditLimit: 100_000 };
const NO_EWB = { vehicleNo: "", distanceKm: "", ewbNo: "" };
const EWB = { vehicleNo: "mh 04-ab 1234", distanceKm: "150", ewbNo: "1234 5678 9012" };

let n = 0;
const stored = (rows: readonly NewMovement[]) => rows.map((m) => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT }) as Movement);
const readyIn = (skuId: string, bins: Record<string, number>) =>
  stored(Object.entries(bins).map(([binId, qty]) => ({ ...PLACE, at: AT, by: "seed", kind: "opening", state: "ready", skuId, qty, ...(binId ? { binId } : {}) }) as NewMovement));

/** Takes an order for these pieces of "a" and sets aside what the ledger has. */
function take(ledger: Movement[], qty: number, id = "bo-1", number = "BO-000001"): { order: BusinessOrder; ledger: Movement[] } {
  const made = newBusinessOrder({ customer: { id: "bc-1", name: "Sample Traders", active: true }, lines: [{ skuId: "a", qty, unitPrice: 800 }] }, { user: as("founder"), at: AT, id, number });
  if (!made.ok) throw new Error(made.error);
  const step = reserve(made.order, ledger, { at: AT, by: "Asha" });
  if (!step.ok) throw new Error(step.error);
  return { order: { ...made.order, lines: step.patch.lines }, ledger: [...ledger, ...stored(step.movements)] };
}
const HUNDRED = take(readyIn("a", { "": 102 }), 100);

type Ctx = Parameters<typeof planDelivery>[2];
const plan = (over: Partial<Ctx> = {}, lines = [{ skuId: "a", qty: 100 }], on = HUNDRED) =>
  planDelivery(on.order, lines, { ledger: on.ledger, customer: SAMPLE, owedMinor: 0, totalMinor: 8_400_000, ewb: EWB, at: AT, by: as("warehouse"), ...over });
const planned = (r: ReturnType<typeof plan>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("the credit limit (R9)", () => {
  it("25,600 owed, limit 1,00,000: 84,000 is refused in the words of the epic, 74,400.00 goes, one paisa more does not", () => {
    expect(plan({ owedMinor: 2_560_000 })).toEqual({ ok: false, error: "This delivery is ₹9,600.00 over the credit limit of Sample Traders. Record a payment, deliver less, or ask the founder." });
    expect(plan({ owedMinor: 2_560_000, totalMinor: 7_440_000 }).ok).toBe(true);
    expect(plan({ owedMinor: 2_560_000, totalMinor: 7_440_001 })).toMatchObject({ ok: false, error: expect.stringContaining("₹0.01 over the credit limit") });
  });

  it("limit 0 needs the whole amount first: an advance of 84,000.00 is enough, 83,999.99 is not", () => {
    const customer = { ...SAMPLE, creditLimit: 0 };
    expect(plan({ customer }).ok).toBe(false);
    expect(plan({ customer, owedMinor: -8_399_999 })).toMatchObject({ ok: false, error: expect.stringContaining("₹0.01 over") });
    expect(plan({ customer, owedMinor: -8_400_000 }).ok).toBe(true);
  });

  it("the founder goes over only with a reason, which is kept with the amount; the warehouse may not even with one", () => {
    const owedMinor = 2_560_000;
    for (const overLimitReason of [undefined, "", "   "]) expect(plan({ owedMinor, by: as("founder"), overLimitReason }).ok).toBe(false);
    expect(plan({ owedMinor, overLimitReason: "They always pay" }).ok).toBe(false);
    const r = planned(plan({ owedMinor, by: as("founder"), overLimitReason: "  They always pay " }));
    expect(r.delivery.overLimitReason).toBe("They always pay");
    const last = r.patch.history.at(-1)!.text;
    expect(last).toContain("₹9,600.00");
    expect(last).toContain("They always pay");
    // inside the limit there is nothing to excuse
    const inside = planned(plan({ by: as("founder"), overLimitReason: "They always pay" }));
    expect(inside.delivery).not.toHaveProperty("overLimitReason");
    expect(inside.patch.history.at(-1)!.text).not.toContain("They always pay");
  });
});

describe("the e-way bill (R10)", () => {
  it("₹50,000.00 with GST needs nothing, one paisa more needs all three fields, and they are stored clean", () => {
    expect(plan({ totalMinor: 5_000_000, ewb: NO_EWB }).ok).toBe(true);
    expect(plan({ totalMinor: 5_000_001, ewb: NO_EWB })).toMatchObject({ ok: false, error: expect.stringContaining("₹50,000") });
    for (const key of ["vehicleNo", "distanceKm", "ewbNo"] as const) expect(plan({ totalMinor: 5_000_001, ewb: { ...EWB, [key]: " " } }).ok, key).toBe(false);
    for (const bad of [{ vehicleNo: "TRUCK" }, { distanceKm: "0" }, { distanceKm: "12.5" }, { ewbNo: "12345678901" }]) expect(plan({ ewb: { ...EWB, ...bad } }).ok, JSON.stringify(bad)).toBe(false);
    expect(planned(plan({ totalMinor: 5_000_001 })).delivery.ewb).toEqual({ vehicleNo: "MH04AB1234", distanceKm: 150, ewbNo: "123456789012" });
  });
});

describe("the pieces (R6)", () => {
  it("whole pieces above zero, on the order, once, and never more than is set aside", () => {
    const part = take(readyIn("a", { "": 82 }), 100); // 82 less 2 kept back: 80 set aside, 20 waiting
    const refused = [[], [{ skuId: "a", qty: 0 }], [{ skuId: "a", qty: -1 }], [{ skuId: "a", qty: 1.5 }], [{ skuId: "a", qty: NaN }], [{ skuId: "a", qty: 81 }], [{ skuId: "b", qty: 1 }], [{ skuId: "a", qty: 1 }, { skuId: "a", qty: 1 }]];
    for (const lines of refused) expect(plan({}, lines, part), JSON.stringify(lines)).toMatchObject({ ok: false, error: expect.stringMatching(/\.$/) });
    expect(planned(plan({}, [{ skuId: "a", qty: 80 }], part)).patch.lines[0]).toMatchObject({ qty: 100, reservedQty: 0, shippedQty: 80, cancelledQty: 0 });
  });

  it("takes them from the bins they were set aside in, and each delivery has its own reference; other orders keep their pieces", () => {
    const first = take(readyIn("a", { "A-02-01": 6, "B-01-01": 6 }), 8);
    const other = take(first.ledger, 2, "bo-2", "BO-000002");
    const mine = { order: { ...first.order, deliveries: [{ id: "BO-000001-1", on: "2026-12-18", lines: [{ skuId: "a", qty: 1 }], invoiceId: "x", returns: [] }] }, ledger: other.ledger };
    const r = planned(plan({}, [{ skuId: "a", qty: 8 }], mine));
    expect(r.delivery).toMatchObject({ id: "BO-000001-2", on: "2026-12-19", lines: [{ skuId: "a", qty: 8 }] });
    const sales = r.movements.filter((m) => m.kind === "sale");
    expect(sales.reduce((s, m) => s + m.qty, 0)).toBe(-8);
    for (const m of sales) expect(m).toMatchObject({ ...PLACE, state: "ready", refType: "business-delivery", refId: "BO-000001-2" });
    for (const m of r.movements.filter((x) => x.kind !== "sale")) expect(m).toMatchObject({ refType: "sales-order", refId: "bo-1" });
    const after = [...mine.ledger, ...stored(r.movements)];
    expect(onHand(after, { ...PLACE, state: "reserved" })).toBe(2);
    expect(onHand(after, { ...PLACE, state: "ready" })).toBe(2);
    for (const binId of ["A-02-01", "B-01-01"]) for (const state of ["ready", "reserved"] as const) expect(onHand(after.filter((m) => m.binId === binId), { ...PLACE, state }), `${binId} ${state}`).toBeGreaterThanOrEqual(0);
  });

  it("a stock step that is already in the ledger is not done twice, and set-aside pieces that are not there are refused", () => {
    const once = planned(plan());
    const again = planned(plan({ ledger: [...HUNDRED.ledger, ...stored(once.movements)] }));
    expect(again.movements).toEqual([]);
    expect(again.patch.lines[0]).toMatchObject({ reservedQty: 0, shippedQty: 100 });
    expect(plan({ ledger: readyIn("a", { "": 102 }) }).ok).toBe(false);
  });
});

it("only the founder and the warehouse deliver", () => {
  expect(USER_ROLES.filter((role) => plan({ by: as(role) }).ok).sort()).toEqual(["founder", "warehouse"]);
});
