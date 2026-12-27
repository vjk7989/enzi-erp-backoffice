import { describe, expect, it } from "vitest";

import type { UserRole } from "../masters";
import type { PoLine, PurchaseOrder } from "../procurement/purchase-order";
import { ARRIVAL_DOCUMENTS, ArrivalSchema, missingDocuments } from "./arrival";
import {
  createIncoming, endIncoming, expectedArrivals, expectedFrom, incomingState, IncomingShipmentSchema, moveDate, onTheWay, recordStep, requiredDocuments, setPapers, shippable,
  type IncomingData, type IncomingInput, type IncomingShipment,
} from "./incoming";

// Expected values come from docs/bmad/epics/e33-incoming-shipments.md (R1-R11, E33.1) and the orchestrator's rulings, by hand.
const as = (role: UserRole) => ({ user: { id: "u1", name: "Asha", role }, at: "2026-12-01T10:00:00Z" });
const ctx = as("sourcing");
const TODAY = "2026-12-08";

const line = (id: string, o: Partial<PoLine> = {}): PoLine => ({
  id, materialId: "m1", qty: 400, uom: "kg", rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0, ...o,
});
const order = (n: number, o: Partial<PurchaseOrder> = {}) =>
  ({ id: `po${n}`, number: `PO-${n}`, status: "confirmed", supplierId: "s1", companyId: "c1", currency: "EUR", deliverToId: "w1", lines: [line(`l${n}`)], ...o }) as unknown as PurchaseOrder;
const db = (o: Partial<IncomingData> = {}): IncomingData => ({
  pos: [order(1), order(2)],
  suppliers: [{ id: "s1", country: "Italy" }, { id: "s2", country: "India" }],
  locations: [{ id: "w1", country: "India" }, { id: "w2", country: "India" }],
  shipments: [], arrivals: [], receipts: [], ...o,
});
const ACROSS = { departed: "2026-12-02", landed: "2026-12-05", cleared: "2026-12-06", arrives: "2026-12-07" };
const take = (n: number, qty: number) => ({ poId: `po${n}`, poLineId: `l${n}`, qty });
const input = (o: Partial<IncomingInput> = {}): IncomingInput => ({ mode: "sea", carrier: "Sea Line", lines: [take(1, 250)], planned: ACROSS, ...o });

function must<T>(r: { ok: true; patch: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
}
/** The refusal sentence; fails the test when the step was allowed. */
function refusal(r: { ok: true; patch: unknown } | { ok: false; error: string }): string {
  if (r.ok) throw new Error("expected a refusal");
  expect(r.error).toMatch(/\S.*\.$/);
  return r.error;
}
const saved = (id = "i1", o: Partial<IncomingInput> = {}, d = db()): IncomingShipment => ({ ...must(createIncoming(input(o), ctx, d)), id, createdAt: ctx.at, updatedAt: ctx.at });
/** A shipment with real dates written in. */
const gone = (s: IncomingShipment, departed: string, landed?: string, cleared?: string): IncomingShipment => ({
  ...s,
  dates: {
    ...s.dates,
    departed: { ...s.dates.departed, actual: departed },
    ...(landed ? { landed: { ...s.dates.landed!, actual: landed } } : {}),
    ...(cleared ? { cleared: { ...s.dates.cleared!, actual: cleared } } : {}),
  },
});
const truck = (id: string, n = 1, shipmentId: string | undefined = "i1") => ({ id, poId: `po${n}`, shipmentId });
const posted = (arrivalId: string, poLineId: string, qty: number, status: "posted" | "draft" = "posted") =>
  ({ arrivalId, status, lines: [{ poLineId, materialId: "m1", uom: "kg" as const, qty, qc: "passed" as const }] });

describe("creating a shipment (R1 to R4)", () => {
  it("holds two orders of one supplier, starts open with no papers, and passes its own schema", () => {
    const s = saved("i1", { lines: [take(1, 250), take(2, 100)] });
    expect(IncomingShipmentSchema.safeParse(s).success).toBe(true);
    expect(s).toMatchObject({ number: "ISH-000001", supplierId: "s1", companyId: "c1", currency: "EUR", deliverToId: "w1", crossBorder: true, status: "open" });
    expect(s.lines).toEqual([take(1, 250), take(2, 100)]);
    expect(Object.values(s.documents)).toEqual(Array(7).fill(false));
    expect(s.history).toHaveLength(1);
    expect(saved("i2", { lines: [take(1, 10)] }, db({ shipments: [s] })).number).toBe("ISH-000002");
  });

  it("refuses a second order of another supplier, company, currency or place, each with its own sentence", () => {
    const others: Partial<PurchaseOrder>[] = [{ supplierId: "s2" }, { companyId: "c2" }, { currency: "INR" }, { deliverToId: "w2" }];
    const said = others.map((o) => refusal(createIncoming(input({ lines: [take(1, 10), take(2, 10)] }), ctx, db({ pos: [order(1), order(2, o)] }))));
    expect(said[0]).toMatch(/supplier/);
    expect(said[1]).toMatch(/company/);
    expect(said[2]).toMatch(/currency/);
    expect(said[3]).toMatch(/place/);
    for (const text of said) expect(text).toContain("PO-2");
  });

  it("takes only orders that can take a delivery", () => {
    const tryIt = (o: Partial<PurchaseOrder>) => createIncoming(input(), ctx, db({ pos: [order(1, o)] }));
    for (const status of ["confirmed", "in-production", "shipped", "partly-received"] as const) expect(tryIt({ status }).ok, status).toBe(true);
    for (const status of ["draft", "sent", "received", "cancelled"] as const) refusal(tryIt({ status }));
    refusal(tryIt({ kind: "service" }));
  });

  it("refuses no lines, an unknown order or line, the same line twice, and a quantity that is not above zero", () => {
    const bad = [[], [take(9, 10)], [{ poId: "po1", poLineId: "l2", qty: 10 }], [take(1, 10), take(1, 10)], [take(1, 0)], [take(1, -5)], [take(1, NaN)]];
    for (const lines of bad) refusal(createIncoming(input({ lines }), ctx, db()));
  });

  it("asks for landing and clearance only across a border, and ignores them within a country", () => {
    refusal(createIncoming(input({ planned: { departed: "2026-12-02", arrives: "2026-12-07" } }), ctx, db()));
    const home = db({ pos: [order(1, { supplierId: "s2" })] });
    expect(saved("i1", { planned: { departed: "2026-12-02", arrives: "2026-12-07" } }, home)).toMatchObject({ crossBorder: false });
    const extra = saved("i1", {}, home);
    expect(extra.dates).toEqual({ departed: { planned: "2026-12-02" }, arrives: { planned: "2026-12-07" } });
  });

  it("takes planned dates in the past and all on one day, but none before the step before it or not on the calendar", () => {
    const day = "2025-01-15";
    expect(createIncoming(input({ planned: { departed: day, landed: day, cleared: day, arrives: day } }), ctx, db()).ok).toBe(true);
    for (const wrong of [{ landed: "2026-12-01" }, { cleared: "2026-12-04" }, { arrives: "2026-12-05" }, { departed: "" }, { arrives: "2027-02-29" }])
      refusal(createIncoming(input({ planned: { ...ACROSS, ...wrong } }), ctx, db()));
  });
});

describe("how much can be shipped (R2)", () => {
  it("counts received, cancelled and on the way, then adds the tolerance of the full order", () => {
    // 400 ordered, 30 cancelled, 100 received, 50 on the way: 220 left; 5% of 400 is 20, so at most 240.
    const l = line("l1", { cancelledQty: 30, receivedQty: 100 });
    const shipments = [saved("i1", { lines: [take(1, 50)] })];
    expect(shippable(l, shipments, [], [])).toEqual({ offer: 220, max: 240 });
    const d = db({ pos: [order(1, { lines: [l] })], shipments });
    expect(createIncoming(input({ lines: [take(1, 240)] }), ctx, d).ok).toBe(true);
    expect(refusal(createIncoming(input({ lines: [take(1, 240.01)] }), ctx, d))).toContain("240");
  });

  it("frees the 10 short of a received shipment and never goes below zero after an over-delivery", () => {
    const s = saved();
    expect(shippable(line("l1", { receivedQty: 240 }), [s], [truck("a1")], [posted("a1", "l1", 240)])).toEqual({ offer: 160, max: 180 });
    expect(shippable(line("l1", { receivedQty: 420 }), [], [], [])).toEqual({ offer: 0, max: 0 });
  });

  it("frees the quantity of a lost or cancelled shipment, so it can be shipped again in full", () => {
    const s = gone(saved("i1", { lines: [take(1, 420)] }), "2026-12-02");
    refusal(createIncoming(input({ lines: [take(1, 1)] }), ctx, db({ shipments: [s] })));
    for (const status of ["lost", "cancelled"] as const) {
      expect(onTheWay({ ...s, status }, "l1", [], [])).toBe(0);
      expect(createIncoming(input({ lines: [take(1, 420)] }), ctx, db({ shipments: [{ ...s, status }] })).ok).toBe(true);
    }
  });
});

describe("the state people read (R10)", () => {
  it("follows the real dates", () => {
    const s = saved();
    const state = (x: IncomingShipment) => incomingState(x, [], []);
    expect([s, gone(s, "2026-12-02"), gone(s, "2026-12-02", "2026-12-05"), gone(s, "2026-12-02", "2026-12-05", "2026-12-06")].map(state)).toEqual(["planned", "on-the-way", "landed", "cleared"]);
  });

  it("is received only when both orders have a posted receipt from it and no truck waits", () => {
    const s = gone(saved("i1", { lines: [take(1, 250), take(2, 100)] }), "2026-12-02");
    const first = posted("a1", "l1", 250);
    expect(incomingState(s, [truck("a1")], [posted("a1", "l1", 250, "draft")])).toBe("at-the-gate");
    expect(incomingState(s, [truck("a1")], [first])).toBe("on-the-way");
    expect(onTheWay(s, "l2", [truck("a1")], [first])).toBe(100);
    const both = [truck("a1"), truck("a2", 2)];
    expect(incomingState(s, both, [first])).toBe("at-the-gate");
    expect(incomingState(s, both, [first, posted("a2", "l2", 90)])).toBe("received");
    expect(onTheWay(s, "l2", both, [first, posted("a2", "l2", 90)])).toBe(0);
  });

  it("keeps the rest on the way while a second truck of the same order waits, and ignores other trucks", () => {
    const s = saved();
    const trucks = [truck("a1"), truck("a2"), { id: "a3", poId: "po1" }, truck("a4", 1, "i9")];
    const receipts = [posted("a1", "l1", 100), posted("a3", "l1", 30), posted("a4", "l1", 40)];
    expect(incomingState(s, trucks, receipts)).toBe("at-the-gate");
    expect(onTheWay(s, "l1", trucks, receipts)).toBe(150);
  });
});

describe("dates (R4, R5)", () => {
  it("moves a planned date within its neighbours, both ends included, and writes from and to", () => {
    const s = saved();
    for (const day of ["2026-12-02", "2026-12-06"]) expect(must(moveDate(s, "landed", day, ctx, TODAY)).dates?.landed).toEqual({ planned: day });
    for (const day of ["2026-12-01", "2026-12-07", "2026-02-30", ""]) refusal(moveDate(s, "landed", day, ctx, TODAY));
    const patch = must(moveDate(s, "arrives", "2026-12-19", ctx, TODAY));
    expect(patch.history).toHaveLength(2);
    expect(patch.history![1]!.text).toMatch(/from 7 Dec 2026 to 19 Dec 2026\./);
    expect(s.dates.arrives.planned).toBe("2026-12-07");
  });

  it("measures against the real date before it, and refuses a step with its real date or that does not exist", () => {
    const s = gone(saved(), "2026-12-04");
    refusal(moveDate(s, "landed", "2026-12-03", ctx, TODAY));
    expect(moveDate(s, "landed", "2026-12-04", ctx, TODAY).ok).toBe(true);
    refusal(moveDate(s, "departed", "2026-12-02", ctx, TODAY));
    const home = saved("i1", {}, db({ pos: [order(1, { supplierId: "s2" })] }));
    refusal(moveDate(home, "landed", "2026-12-05", ctx, TODAY));
    refusal(recordStep(gone(home, "2026-12-02"), "cleared", "2026-12-05", ctx, TODAY));
  });

  it("records real dates in order: today is fine, tomorrow, too early, out of turn and twice are not", () => {
    const s = saved();
    refusal(recordStep(s, "landed", "2026-12-05", ctx, TODAY));
    refusal(recordStep(s, "departed", "2026-12-09", ctx, TODAY));
    refusal(recordStep(s, "departed", "", ctx, TODAY));
    const patch = must(recordStep(s, "departed", TODAY, ctx, TODAY));
    expect(patch.dates?.departed).toEqual({ planned: "2026-12-02", actual: TODAY });
    expect(patch.history).toHaveLength(2);
    const left = gone(s, "2026-12-04");
    refusal(recordStep(left, "departed", "2026-12-04", ctx, TODAY));
    refusal(recordStep(left, "landed", "2026-12-03", ctx, TODAY));
    expect(recordStep(left, "landed", "2026-12-04", ctx, TODAY).ok).toBe(true);
    refusal(recordStep({ ...left, documents: { ...left.documents, billOfEntry: true }, billOfEntryNo: "BE-1" }, "cleared", "2026-12-05", ctx, TODAY));
  });
});

describe("papers (R7, R8)", () => {
  it("clears customs with the bill of entry and its number alone; either one missing refuses", () => {
    const s = gone(saved(), "2026-12-02", "2026-12-05");
    const ticked = { ...s.documents, billOfEntry: true };
    const all = Object.fromEntries(ARRIVAL_DOCUMENTS.map((d) => [d.key, d.key !== "billOfEntry"])) as typeof ticked;
    for (const wrong of [{ documents: ticked }, { documents: ticked, billOfEntryNo: "  " }, { documents: all, billOfEntryNo: "BE-1" }])
      expect(refusal(recordStep({ ...s, ...wrong }, "cleared", "2026-12-06", ctx, TODAY))).toMatch(/bill of entry/i);
    expect(must(recordStep({ ...s, documents: ticked, billOfEntryNo: "BE-1" }, "cleared", "2026-12-06", ctx, TODAY)).dates?.cleared?.actual).toBe("2026-12-06");
  });

  it("lets the bill of entry be emptied before clearance, and trims the numbers", () => {
    const s = { ...saved(), billOfEntryNo: "BE-1" };
    expect(must(setPapers(s, s.documents, "", " BL-7 ", ctx))).toMatchObject({ billOfEntryNo: undefined, transportNo: "BL-7" });
  });

  it("reads an old stored arrival as before: valid, all seven asked for, listed in the fixed order", () => {
    const old = {
      id: "a1", createdAt: "t", updatedAt: "t", number: "ARR-0001", poId: "po1", arrivedAt: "2026-12-11", vehicleNo: "MH04", carrier: "VRL", lrAwbNo: "LR-9", cartons: 4,
      documents: { ...saved().documents, packingList: true },
    };
    const read = ArrivalSchema.parse(old);
    expect(read).toEqual(old);
    expect(missingDocuments(read)).toEqual(ARRIVAL_DOCUMENTS.filter((d) => d.key !== "packingList").map((d) => d.label));
    expect(missingDocuments({ ...read, crossBorder: false })).toEqual(["Commercial invoice", "Bill of lading / airway bill"]);
    expect(requiredDocuments(true)).toHaveLength(7);
  });
});

describe("ending a shipment (R11) and rights", () => {
  it("loses only after departure, cancels only before, always with a reason", () => {
    const s = saved();
    const left = gone(s, "2026-12-02");
    refusal(endIncoming(s, "lost", "Sank", ctx, []));
    refusal(endIncoming(left, "cancelled", "Not needed", ctx, []));
    refusal(endIncoming(left, "lost", "   ", ctx, []));
    const patch = must(endIncoming(s, "cancelled", " Not needed ", ctx, []));
    expect(patch.status).toBe("cancelled");
    expect(patch.history!.at(-1)!.text).toContain("Not needed");
  });

  it("refuses both once a truck of this shipment arrived, but not for a truck of another one", () => {
    const s = saved();
    const left = gone(s, "2026-12-02");
    refusal(endIncoming(left, "lost", "Sank", ctx, [truck("a1")]));
    refusal(endIncoming(s, "cancelled", "Not needed", ctx, [truck("a1")]));
    expect(endIncoming(left, "lost", "Sank", ctx, [truck("a1", 1, "i9"), { id: "a2", poId: "po1" }]).ok).toBe(true);
  });

  it("changes nothing on a lost or cancelled shipment, nor for a role without the right", () => {
    const s = gone(saved(), "2026-12-02");
    const all = (x: IncomingShipment, c: typeof ctx) => [
      moveDate(x, "arrives", "2026-12-20", c, TODAY), recordStep(x, "landed", "2026-12-05", c, TODAY), setPapers(x, x.documents, undefined, undefined, c), endIncoming(x, "lost", "Sank", c, []),
    ];
    for (const r of all(s, ctx)) expect(r.ok).toBe(true);
    for (const status of ["lost", "cancelled"] as const) all({ ...s, status }, ctx).forEach(refusal);
    for (const role of ["warehouse", "finance", "auditor"] as const) {
      all(s, as(role)).forEach(refusal);
      refusal(createIncoming(input(), as(role), db()));
    }
    expect(createIncoming(input(), as("founder"), db()).ok).toBe(true);
  });
});

describe("expected arrivals", () => {
  const list = (o: Partial<Parameters<typeof expectedArrivals>[0]>) => expectedArrivals({ shipments: [], arrivals: [], receipts: [], pos: [], today: TODAY, ...o });

  it("is not late on the day itself, counts days over a year end, and is 0 at the gate", () => {
    const s = saved();
    expect(list({ shipments: [s], today: "2026-12-07" })[0]!.daysLate).toBe(0);
    expect(list({ shipments: [s], today: "2027-01-02" })[0]!.daysLate).toBe(26);
    expect(list({ shipments: [s], arrivals: [truck("a1")], today: "2027-01-02" })[0]).toMatchObject({ state: "at-the-gate", daysLate: 0 });
  });

  it("drops received, lost and cancelled shipments, and names the papers still missing", () => {
    const s = saved();
    expect(list({ shipments: [s], arrivals: [truck("a1")], receipts: [posted("a1", "l1", 240)] })).toEqual([]);
    expect(list({ shipments: [{ ...s, status: "lost" }, { ...s, status: "cancelled" }] })).toEqual([]);
    const home = saved("i1", {}, db({ pos: [order(1, { supplierId: "s2" })] }));
    expect(list({ shipments: [{ ...home, documents: { ...home.documents, packingList: true } }] })[0]!.missing).toEqual(["Commercial invoice", "Bill of lading / airway bill"]);
  });

  it("lists an order only for what is not on a shipment, from the earliest open due date, sorted by date", () => {
    const po = order(1, { lines: [line("l1", { dueDate: "2026-12-03" }), line("l1b", { dueDate: "2026-12-05" })] });
    const s = saved("i1", { lines: [take(1, 400)] }, db({ pos: [po] }));
    // l1 is fully on its way, so the order's row dates from l1b; the shipment is planned for the 7th.
    expect(list({ shipments: [s], pos: [po] }).map((r) => [r.kind, r.id, r.expectedOn, r.daysLate])).toEqual([["not-shipped", "po1", "2026-12-05", 3], ["shipment", "i1", "2026-12-07", 1]]);
    // a truck of the shipment at the gate does not hide the line nobody shipped
    expect(list({ shipments: [s], pos: [po], arrivals: [truck("a1")] }).map((r) => r.kind)).toEqual(["not-shipped", "shipment"]);
    expect(list({ shipments: [s], pos: [order(1)] }).map((r) => r.kind)).toEqual(["shipment"]);
    expect(list({ pos: [order(1, { status: "draft" }), order(2, { status: "cancelled" })] })).toEqual([]);
  });
});

describe("what a receipt should expect (E33.4)", () => {
  const both = () => saved("i1", { lines: [take(1, 400), take(2, 100)] });

  it("says nothing without a shipment, or for a truck of another one", () => {
    expect(expectedFrom({ poId: "po1" }, undefined, [], [])).toBeUndefined();
    expect(expectedFrom({ poId: "po1", shipmentId: "i1" }, undefined, [], [])).toBeUndefined();
    expect(expectedFrom({ poId: "po1" }, both(), [], [])).toBeUndefined();
    expect(expectedFrom({ poId: "po1", shipmentId: "i9" }, both(), [], [])).toBeUndefined();
  });

  it("gives only the lines of the arrival's own order, and leaves out what is not on the shipment", () => {
    const at = [truck("a1", 1), truck("a2", 2)];
    expect([...expectedFrom(at[0]!, both(), at, [])!]).toEqual([["l1", 400]]);
    expect([...expectedFrom(at[1]!, both(), at, [posted("a1", "l1", 390)])!]).toEqual([["l2", 100]]);
  });

  it("the second truck gets what the first left; drafts and trucks of others take nothing", () => {
    const at = [truck("a1"), truck("a2"), truck("a3", 1, "i9")];
    const s = saved("i1", { lines: [take(1, 400.3)] });
    const left = (...r: ReturnType<typeof posted>[]) => expectedFrom(at[1]!, s, at, r)!.get("l1");
    expect(left(posted("a1", "l1", 200.1))).toBe(200.2);
    expect(left(posted("a1", "l1", 200.1, "draft"), posted("a3", "l1", 50))).toBe(400.3);
    expect(left(posted("a1", "l1", 405))).toBe(0);
  });

  it("damaged goods came too: 190 good and 10 damaged of 400 leave 200, so they are not claimed again as short", () => {
    const at = [truck("a1"), truck("a2")];
    const first = posted("a1", "l1", 190);
    const receipt = { ...first, lines: [{ ...first.lines[0]!, shippedQty: 200, damagedQty: 10 }] };
    expect(expectedFrom(at[1]!, saved("i1", { lines: [take(1, 400)] }), at, [receipt])!.get("l1")).toBe(200);
  });
});
