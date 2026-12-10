import { describe, expect, it } from "vitest";
import type { FxRate, UserRole } from "../masters";
import {
  applyTransition,
  attentionKind,
  canEditPrice,
  canRaise,
  canReceive,
  canTransition,
  convertQty,
  isLate,
  latestRateToInr,
  lineDifference,
  lineDifferenceValue,
  lineMaxReceivable,
  lineRemaining,
  PO_STATUSES,
  PurchaseOrderSchema,
  poTotals,
  receivedPct,
  sampleGateBlocks,
  statusAfterReceipt,
  withinTolerance,
  type PoLine,
  type PoStatus,
  type PurchaseOrder,
} from "./purchase-order";

const line = (over: Partial<PoLine> = {}): PoLine => ({
  id: "l1",
  materialId: "mat-jer-ember",
  qty: 1200,
  uom: "m",
  rate: 312,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-05",
  receivedQty: 0,
  invoicedQty: 0,
  ...over,
});

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1",
  createdAt: "t",
  updatedAt: "t",
  number: "PO-IN-000212",
  status: "draft",
  companyId: "co-in",
  supplierId: "sup-shree",
  deliverToId: "loc-kavya",
  currency: "INR",
  fxRate: 1,
  paymentTerms: "Net 45 days",
  purpose: "Pace Tee",
  ownerId: "usr-aditi",
  orderDate: "2026-11-14",
  lines: [line()],
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  notes: "",
  history: [],
  ...over,
});

const actor = (role: UserRole) => ({ id: `usr-${role}`, name: role, role });
const founder = actor("founder");
const sourcing = actor("sourcing");
const NON_RAISERS: UserRole[] = ["designer", "qc", "finance", "warehouse"];

/* ---------- transitions ---------- */

// Moves a person makes by hand (plan: PO lifecycle, cancel from draft/sent/confirmed, cancel the remainder closes partly-received).
// partly-received and received are reached by posting a receipt, not by hand.
const ALLOWED: Array<[PoStatus, PoStatus]> = [
  ["draft", "sent"],
  ["sent", "confirmed"],
  ["confirmed", "in-production"],
  ["in-production", "shipped"],
  ["received", "closed"],
  ["partly-received", "closed"], // cancel the remainder
  ["draft", "cancelled"],
  ["draft", "pending-approval"], // the engine decides between sent and pending-approval
  ["pending-approval", "cancelled"],
  ["sent", "cancelled"],
  ["confirmed", "cancelled"],
];
// confirmed → shipped (skipping production) is not specified either way, so it is left out of the matrix.
const UNSPECIFIED = new Set(["confirmed>shipped"]);

describe("canTransition: the full matrix", () => {
  const allowed = new Set(ALLOWED.map(([a, b]) => `${a}>${b}`));
  for (const from of PO_STATUSES) {
    for (const to of PO_STATUSES) {
      const key = `${from}>${to}`;
      if (UNSPECIFIED.has(key)) continue;
      const expected = allowed.has(key);
      it(`${from} → ${to} is ${expected ? "allowed" : "refused"} for the founder and sourcing`, () => {
        expect(canTransition(po({ status: from }), to, founder)).toBe(expected);
        expect(canTransition(po({ status: from }), to, sourcing)).toBe(expected);
      });
    }
  }
});

describe("canTransition: cancel", () => {
  it.each(["draft", "sent", "confirmed"] as const)("can cancel from %s", (s) => {
    expect(canTransition(po({ status: s }), "cancelled", founder)).toBe(true);
  });
  it.each(["in-production", "shipped", "partly-received", "received", "closed", "cancelled"] as const)("cannot cancel from %s", (s) => {
    expect(canTransition(po({ status: s }), "cancelled", founder)).toBe(false);
  });
});

describe("canTransition: cancel the remainder (closing a partly-received order)", () => {
  it("is open on a partly-received order", () => {
    const p = po({ status: "partly-received", lines: [line({ receivedQty: 1080 })] });
    expect(canTransition(p, "closed", sourcing)).toBe(true);
  });
  it.each(["draft", "sent", "confirmed", "in-production", "shipped", "closed", "cancelled"] as const)(
    "is not open from %s",
    (s) => {
      expect(canTransition(po({ status: s }), "closed", founder)).toBe(false);
    },
  );
});

describe("canTransition: roles", () => {
  it.each(NON_RAISERS)("%s cannot make any move", (role) => {
    for (const [from, to] of ALLOWED) expect(canTransition(po({ status: from }), to, actor(role))).toBe(false);
  });
  it("only sourcing and founder raise", () => {
    expect(canRaise(founder)).toBe(true);
    expect(canRaise(sourcing)).toBe(true);
    for (const r of NON_RAISERS) expect(canRaise(actor(r))).toBe(false);
  });
  it("cannot send an order with no lines", () => {
    expect(canTransition(po({ lines: [] }), "sent", founder)).toBe(false);
  });
});

describe("applyTransition", () => {
  it("refuses a forbidden move and leaves the order as it was", () => {
    const p = po({ status: "shipped" });
    expect(() => applyTransition(p, "cancelled", founder, "2026-12-10T10:00:00Z")).toThrow(/Cannot move/);
    expect(p.status).toBe("shipped");
    expect(p.history).toHaveLength(0);
  });
  it("refuses a designer even on an allowed move", () => {
    expect(() => applyTransition(po(), "sent", actor("designer"), "t")).toThrow();
  });
  it("adds the newest history entry first, with who and when", () => {
    const p = po({ history: [{ at: "a", by: "x", text: "Created the order" }] });
    const out = applyTransition(p, "sent", sourcing, "2026-12-10T10:00:00Z");
    expect(out.status).toBe("sent");
    expect(out.history[0]).toEqual({ at: "2026-12-10T10:00:00Z", by: "sourcing", text: "Sent to the supplier" });
    expect(out.history).toHaveLength(2);
  });
  it("does not mutate the input order", () => {
    const p = po();
    applyTransition(p, "sent", founder, "t");
    expect(p.status).toBe("draft");
  });
});

/* ---------- price edit ---------- */

describe("canEditPrice", () => {
  it("the raiser may edit price on a draft", () => {
    expect(canEditPrice(po({ status: "draft" }), sourcing)).toBe(true);
    expect(canEditPrice(po({ status: "draft" }), founder)).toBe(true);
  });
  it.each(NON_RAISERS)("%s cannot edit price even on a draft", (role) => {
    expect(canEditPrice(po({ status: "draft" }), actor(role))).toBe(false);
  });
  it.each(["sent", "confirmed", "in-production", "shipped", "partly-received"] as const)(
    "after %s only the founder edits price",
    (s) => {
      expect(canEditPrice(po({ status: s }), founder)).toBe(true);
      expect(canEditPrice(po({ status: s }), sourcing)).toBe(false);
      for (const r of NON_RAISERS) expect(canEditPrice(po({ status: s }), actor(r))).toBe(false);
    },
  );
});

/* ---------- totals ---------- */

describe("poTotals", () => {
  it("adds lines, tax and charges", () => {
    const t = poTotals(
      po({
        lines: [line({ qty: 1200, rate: 312, taxPct: 5 }), line({ id: "l2", qty: 10, rate: 100, taxPct: 12 })],
        charges: { freight: 480, insurance: 60, duty: 10, other: 5 },
      }),
    );
    expect(t.subtotal).toBe(374400 + 1000);
    expect(t.tax).toBe(18720 + 120);
    expect(t.charges).toBe(555);
    expect(t.total).toBe(375400 + 18840 + 555);
    expect(t.totalInr).toBe(t.total);
  });

  it("design figures for PO-IN-000212: goods ex-tax ₹3,74,400", () => {
    expect(poTotals(po()).subtotal).toBe(374400);
  });

  it("rounds each line to paise", () => {
    const t = poTotals(po({ lines: [line({ qty: 3, rate: 33.333, taxPct: 5 })] }));
    expect(t.subtotal).toBe(100);
    expect(t.tax).toBe(5);
    expect(t.total).toBe(105);
  });

  it("no floating dust in sums of many small lines", () => {
    const lines = Array.from({ length: 10 }, (_, i) => line({ id: `l${i}`, qty: 1, rate: 0.1, taxPct: 0 }));
    expect(poTotals(po({ lines })).subtotal).toBe(1);
  });

  it("converts to rupees with the fx rate and rounds to the rupee", () => {
    const t = poTotals(
      po({
        currency: "EUR",
        fxRate: 90.4,
        lines: [line({ qty: 500, uom: "kg", rate: 31, taxPct: 5 })],
        charges: { freight: 480, insurance: 60, duty: 0, other: 0 },
      }),
    );
    expect(t.total).toBe(15500 + 775 + 540);
    expect(t.totalInr).toBe(Math.round(16815 * 90.4));
    expect(Number.isInteger(t.totalInr)).toBe(true);
  });

  it("a zero-quantity line adds nothing", () => {
    const t = poTotals(po({ lines: [line({ qty: 0 })] }));
    expect(t).toMatchObject({ subtotal: 0, tax: 0, total: 0, totalInr: 0 });
  });
});

describe("latestRateToInr", () => {
  const rates: FxRate[] = [
    { id: "a", createdAt: "", updatedAt: "", date: "2026-12-01", from: "USD", to: "INR", rate: 83.4 },
    { id: "b", createdAt: "", updatedAt: "", date: "2026-12-08", from: "USD", to: "INR", rate: 83.6 },
    { id: "c", createdAt: "", updatedAt: "", date: "2026-12-08", from: "INR", to: "SGD", rate: 0.016 },
  ];
  it("INR is 1 even with no rates", () => expect(latestRateToInr([], "INR")).toBe(1));
  it("picks the latest dated rate, whatever the order", () => {
    expect(latestRateToInr(rates, "USD")).toBe(83.6);
    expect(latestRateToInr([...rates].reverse(), "USD")).toBe(83.6);
  });
  it("uses the inverse of a rupee-to-currency rate", () => expect(latestRateToInr(rates, "SGD")).toBe(62.5));
  it("is undefined when there is no rate at all", () => {
    expect(latestRateToInr(rates, "CNY")).toBeUndefined();
    expect(latestRateToInr([], "EUR")).toBeUndefined();
  });
});

describe("PurchaseOrderSchema refuses bad money and quantities", () => {
  const ok = (p: PurchaseOrder) => PurchaseOrderSchema.safeParse(p).success;
  it("accepts the base order", () => expect(ok(po())).toBe(true));
  it("refuses a missing or zero fx rate", () => {
    expect(ok(po({ fxRate: 0 }))).toBe(false);
    expect(ok(po({ fxRate: -1 }))).toBe(false);
    expect(ok(po({ fxRate: Number.NaN }))).toBe(false);
  });
  it("refuses a zero or negative quantity with a plain message", () => {
    const r = PurchaseOrderSchema.safeParse(po({ lines: [line({ qty: 0 })] }));
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].message).toBe("Enter a quantity above zero");
    expect(ok(po({ lines: [line({ qty: -1 })] }))).toBe(false);
  });
  it("refuses negative rate, tax, tolerance and charges", () => {
    expect(ok(po({ lines: [line({ rate: -0.01 })] }))).toBe(false);
    expect(ok(po({ lines: [line({ taxPct: -1 })] }))).toBe(false);
    expect(ok(po({ lines: [line({ tolerancePct: -1 })] }))).toBe(false);
    for (const k of ["freight", "insurance", "duty", "other"] as const)
      expect(ok(po({ charges: { freight: 0, insurance: 0, duty: 0, other: 0, [k]: -1 } }))).toBe(false);
  });
  it("tax 0 and 100 are allowed, 100.01 is not", () => {
    expect(ok(po({ lines: [line({ taxPct: 0 })] }))).toBe(true);
    expect(ok(po({ lines: [line({ taxPct: 100 })] }))).toBe(true);
    expect(ok(po({ lines: [line({ taxPct: 100.01 })] }))).toBe(false);
  });
  it("a zero rate is allowed (free samples)", () => expect(ok(po({ lines: [line({ rate: 0 })] }))).toBe(true));
  it("needs at least one line", () => expect(ok(po({ lines: [] }))).toBe(false));
});

/* ---------- unit conversion ---------- */

describe("convertQty", () => {
  const jersey = { mPerKg: 4.6, mPerRoll: undefined };
  const twill = { mPerKg: undefined, mPerRoll: 60 };
  const both = { mPerKg: 4.6, mPerRoll: 60 };
  it("m ↔ kg with mPerKg", () => {
    expect(convertQty(jersey, 46, "m", "kg")).toBe(10);
    expect(convertQty(jersey, 10, "kg", "m")).toBe(46);
    expect(convertQty(jersey, 1200, "m", "kg")).toBe(260.87);
  });
  it("m ↔ roll with mPerRoll", () => {
    expect(convertQty(twill, 120, "m", "roll")).toBe(2);
    expect(convertQty(twill, 2, "roll", "m")).toBe(120);
  });
  it("kg → roll goes through metres", () => expect(convertQty(both, 60, "kg", "roll")).toBe(4.6));
  it("missing conversion is undefined, not zero", () => {
    expect(convertQty(jersey, 10, "m", "roll")).toBeUndefined();
    expect(convertQty(jersey, 10, "roll", "m")).toBeUndefined();
    expect(convertQty(twill, 10, "kg", "m")).toBeUndefined();
    expect(convertQty({}, 10, "m", "kg")).toBeUndefined();
  });
  it("a zero conversion factor counts as missing (no divide by zero)", () => {
    expect(convertQty({ mPerKg: 0 }, 10, "m", "kg")).toBeUndefined();
    expect(convertQty({ mPerKg: 0 }, 10, "kg", "m")).toBeUndefined();
    expect(convertQty({ mPerRoll: 0 }, 10, "m", "roll")).toBeUndefined();
  });
  it("zero quantity converts to zero", () => {
    expect(convertQty(jersey, 0, "m", "kg")).toBe(0);
    expect(convertQty(jersey, 0, "kg", "m")).toBe(0);
  });
  it("pieces never convert; same unit is identity", () => {
    expect(convertQty(both, 10, "pcs", "m")).toBeUndefined();
    expect(convertQty(both, 10, "m", "pcs")).toBeUndefined();
    expect(convertQty({}, 7, "pcs", "pcs")).toBe(7);
    expect(convertQty({}, 7, "roll", "roll")).toBe(7);
  });
});

/* ---------- tolerance ---------- */

describe("tolerance: ordered × (1 + tol%)", () => {
  it("exactly the limit is accepted; just above is refused", () => {
    const l = line({ qty: 1200, tolerancePct: 5 });
    expect(lineMaxReceivable(l)).toBe(1260);
    expect(withinTolerance(l, 1260)).toBe(true);
    expect(withinTolerance(l, 1260.01)).toBe(false);
  });
  it("limits with floating-point noise still accept the exact limit", () => {
    const l = line({ qty: 100, tolerancePct: 3 }); // 100 × 1.03 = 103.00000000000001
    expect(withinTolerance(l, 103)).toBe(true);
    expect(withinTolerance(l, 103.01)).toBe(false);
  });
  it("a limit with a third decimal is not rounded up past ordered × (1 + tol%)", () => {
    // 250.5 m × 1.03 = 258.015 m; 258.02 m is above that and must be refused.
    const l = line({ qty: 250.5, tolerancePct: 3 });
    expect(withinTolerance(l, 258.01)).toBe(true);
    expect(withinTolerance(l, 258.02)).toBe(false);
  });
  it("tolerance 0: exactly ordered is fine, any more is refused", () => {
    const l = line({ qty: 500, tolerancePct: 0 });
    expect(withinTolerance(l, 500)).toBe(true);
    expect(withinTolerance(l, 500.01)).toBe(false);
  });
  it("counts what was already received (several receipts)", () => {
    const l = line({ qty: 1000, tolerancePct: 5, receivedQty: 1000 });
    expect(withinTolerance(l, 50)).toBe(true);
    expect(withinTolerance(l, 51)).toBe(false);
    expect(withinTolerance({ ...l, receivedQty: 1050 }, 0)).toBe(true);
    expect(withinTolerance({ ...l, receivedQty: 1050 }, 0.01)).toBe(false);
  });
  it("zero received is within tolerance", () => expect(withinTolerance(line(), 0)).toBe(true));
});

describe("remaining, difference and received %", () => {
  it("design: 1,080 of 1,200 m is −120 m worth ₹37,440", () => {
    const l = line({ receivedQty: 1080 });
    expect(lineRemaining(l)).toBe(120);
    expect(lineDifference(l)).toBe(-120);
    expect(lineDifferenceValue(l)).toBe(-37440);
    expect(receivedPct(po({ lines: [l] }))).toBe(90);
  });
  it("over-received: remaining 0, difference positive, % capped at 100", () => {
    const l = line({ qty: 100, receivedQty: 104 });
    expect(lineRemaining(l)).toBe(0);
    expect(lineDifference(l)).toBe(4);
    expect(receivedPct(po({ lines: [l] }))).toBe(100);
  });
  it("received % with nothing ordered is 0, not NaN", () => {
    expect(receivedPct(po({ lines: [] }))).toBe(0);
  });
  it("an over line does not hide a short line in received %", () => {
    const lines = [line({ qty: 100, receivedQty: 150 }), line({ id: "l2", qty: 100, receivedQty: 0 })];
    expect(receivedPct(po({ lines }))).toBe(50);
  });
});

/* ---------- late ---------- */

describe("isLate(po, today)", () => {
  const today = "2026-12-10";
  const live = (over: Partial<PoLine>, status: PoStatus = "confirmed") => po({ status, lines: [line(over)] });
  it("due today is not late", () => expect(isLate(live({ dueDate: today }), today)).toBe(false));
  it("due yesterday and nothing in is late", () => expect(isLate(live({ dueDate: "2026-12-09" }), today)).toBe(true));
  it("due tomorrow is not late", () => expect(isLate(live({ dueDate: "2026-12-11" }), today)).toBe(false));
  it("due yesterday but partly in is late", () =>
    expect(isLate(live({ dueDate: "2026-12-09", receivedQty: 1199 }, "partly-received"), today)).toBe(true));
  it("fully received but past due is not late", () => {
    expect(isLate(live({ dueDate: "2026-12-01", receivedQty: 1200 }, "received"), today)).toBe(false);
    // a fully received line inside a live order is not late on its own
    const p = po({
      status: "partly-received",
      lines: [line({ dueDate: "2026-12-01", receivedQty: 1200 }), line({ id: "l2", dueDate: "2026-12-20", receivedQty: 0 })],
    });
    expect(isLate(p, today)).toBe(false);
  });
  it("over-received and past due is not late", () =>
    expect(isLate(live({ dueDate: "2026-12-01", receivedQty: 1210 }, "partly-received"), today)).toBe(false));
  it.each(["cancelled", "closed"] as const)("%s is never late", (s) =>
    expect(isLate(live({ dueDate: "2020-01-01", receivedQty: 0 }, s), today)).toBe(false));
  it.each(["sent", "confirmed", "in-production", "shipped", "partly-received"] as const)("%s can be late", (s) =>
    expect(isLate(live({ dueDate: "2026-12-01" }, s), today)).toBe(true));
  it("crosses a month and a year boundary", () => {
    expect(isLate(live({ dueDate: "2026-12-31" }), "2027-01-01")).toBe(true);
    expect(isLate(live({ dueDate: "2027-01-01" }), "2027-01-01")).toBe(false);
  });
});

describe("attentionKind", () => {
  const today = "2026-12-10";
  it("short when partly received with something still to come", () =>
    expect(attentionKind(po({ status: "partly-received", lines: [line({ receivedQty: 1080, dueDate: "2026-12-20" })] }), today)).toBe("short"));
  it("over when more than ordered has arrived", () =>
    expect(attentionKind(po({ status: "received", lines: [line({ receivedQty: 1250 })] }), today)).toBe("over"));
  it("late when due has passed and nothing arrived", () =>
    expect(attentionKind(po({ status: "confirmed", lines: [line({ dueDate: "2026-12-01" })] }), today)).toBe("late"));
  it("nothing for an on-time, untouched order, a closed or a cancelled one", () => {
    expect(attentionKind(po({ status: "confirmed", lines: [line({ dueDate: "2026-12-20" })] }), today)).toBeNull();
    expect(attentionKind(po({ status: "closed", lines: [line({ receivedQty: 1080 })] }), today)).toBeNull();
    expect(attentionKind(po({ status: "cancelled", lines: [line({ dueDate: "2026-12-01" })] }), today)).toBeNull();
  });
});

describe("statusAfterReceipt and canReceive", () => {
  it("received when every line is in; partly-received otherwise", () => {
    expect(statusAfterReceipt([line({ receivedQty: 1200 })])).toBe("received");
    expect(statusAfterReceipt([line({ receivedQty: 1199.99 })])).toBe("partly-received");
    expect(statusAfterReceipt([line({ receivedQty: 1300 }), line({ id: "l2", receivedQty: 0 })])).toBe("partly-received");
  });
  it.each(["confirmed", "in-production", "shipped", "partly-received"] as const)("%s can take a delivery", (s) =>
    expect(canReceive({ status: s })).toBe(true));
  it.each(["draft", "sent", "received", "closed", "cancelled"] as const)("%s cannot take a delivery", (s) =>
    expect(canReceive({ status: s })).toBe(false));
});

/* ---------- sample gate ---------- */

describe("sampleGateBlocks", () => {
  const needs = (id: string) => id === "mat-jer-ember";
  it("blocks a needsSample material with no approved sample", () => {
    expect(sampleGateBlocks(po(), needs, () => false)).toEqual(["mat-jer-ember"]);
  });
  it("passes once a sample is approved", () => {
    expect(sampleGateBlocks(po(), needs, () => true)).toEqual([]);
  });
  it("ignores materials that do not need a sample", () => {
    expect(sampleGateBlocks(po({ lines: [line({ materialId: "mat-zip" })] }), needs, () => false)).toEqual([]);
  });
  it("lists a blocked material once even on several lines", () => {
    const p = po({ lines: [line(), line({ id: "l2" }), line({ id: "l3", materialId: "mat-zip" })] });
    expect(sampleGateBlocks(p, needs, () => false)).toEqual(["mat-jer-ember"]);
  });
  it("checks each material separately", () => {
    const p = po({ lines: [line(), line({ id: "l2", materialId: "mat-rib-ember" })] });
    expect(sampleGateBlocks(p, () => true, (id) => id === "mat-jer-ember")).toEqual(["mat-rib-ember"]);
  });
});
