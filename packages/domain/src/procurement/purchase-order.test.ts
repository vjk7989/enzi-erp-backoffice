import { describe, expect, it } from "vitest";
import {
  applyTransition,
  attentionKind,
  canEditPrice,
  isEditable,
  canTransition,
  changeOrder,
  changeProblem,
  convertQty,
  isLate,
  latestRateToInr,
  lineDifference,
  lineDifferenceValue,
  PurchaseOrderSchema,
  poTotals,
  receivedPct,
  recordLateReason,
  sampleGateBlocks,
  withinTolerance,
  type PoLine,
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

const founder = { id: "usr-sujith", name: "Sujith", role: "founder" as const };
const sourcing = { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const };
const designer = { id: "usr-kabir", name: "Kabir Menon", role: "designer" as const };

describe("poTotals", () => {
  it("adds lines, tax and charges and converts to rupees", () => {
    const t = poTotals({
      lines: [line(), line({ id: "l2", qty: 10, rate: 2.5, taxPct: 0 })],
      charges: { freight: 100, insurance: 20, duty: 30, other: 50 },
      fxRate: 83.6,
    });
    expect(t.subtotal).toBe(374425);
    expect(t.tax).toBe(18720);
    expect(t.charges).toBe(200);
    expect(t.total).toBe(393345);
    expect(t.totalInr).toBe(Math.round(393345 * 83.6));
  });
});

describe("rates and conversions", () => {
  const rates = [
    { id: "a", createdAt: "", updatedAt: "", date: "2026-12-01", from: "USD", to: "INR", rate: 83.4 },
    { id: "b", createdAt: "", updatedAt: "", date: "2026-12-08", from: "USD", to: "INR", rate: 83.6 },
  ];
  it("picks the latest rate, 1 for INR, undefined when unknown", () => {
    expect(latestRateToInr(rates, "USD")).toBe(83.6);
    expect(latestRateToInr(rates, "INR")).toBe(1);
    expect(latestRateToInr(rates, "JPY")).toBeUndefined();
  });
  it("converts m, kg and roll through the material", () => {
    const mat = { mPerKg: 4.6, mPerRoll: 60 };
    expect(convertQty(mat, 460, "m", "kg")).toBe(100);
    expect(convertQty(mat, 2, "roll", "m")).toBe(120);
    expect(convertQty({ mPerKg: 4.6 }, 1, "roll", "m")).toBeUndefined();
    expect(convertQty({}, 5, "pcs", "pcs")).toBe(5);
  });
});

describe("receiving", () => {
  it("allows receipt up to ordered × (1 + tolerance%) and no more", () => {
    const l = line({ receivedQty: 1000 });
    expect(withinTolerance(l, 260)).toBe(true); // 1260 = 1200 × 1.05
    expect(withinTolerance(l, 261)).toBe(false);
  });
  it("reports short quantity and value", () => {
    const l = line({ receivedQty: 1080 });
    expect(lineDifference(l)).toBe(-120);
    expect(lineDifferenceValue(l)).toBe(-37440);
  });
  it("caps received percent at 100", () => {
    expect(receivedPct(po({ lines: [line({ receivedQty: 1080 })] }))).toBe(90);
    expect(receivedPct(po({ lines: [line({ receivedQty: 1250 })] }))).toBe(100);
  });
});

describe("isLate", () => {
  it("is late when due has passed and the line is not fully received", () => {
    expect(isLate(po({ status: "confirmed" }), "2026-12-10")).toBe(true);
    expect(isLate(po({ status: "confirmed" }), "2026-12-05")).toBe(false);
  });
  it("is not late when fully received, or when draft, closed or cancelled", () => {
    expect(isLate(po({ status: "confirmed", lines: [line({ receivedQty: 1200 })] }), "2026-12-10")).toBe(false);
    for (const s of ["draft", "received", "closed", "cancelled"] as const) {
      expect(isLate(po({ status: s }), "2026-12-10")).toBe(false);
    }
  });
});

describe("attentionKind", () => {
  it("is short when partly received with a remainder, late when only overdue", () => {
    expect(attentionKind(po({ status: "partly-received", lines: [line({ receivedQty: 1080 })] }), "2026-12-10")).toBe("short");
    expect(attentionKind(po({ status: "shipped" }), "2026-12-10")).toBe("late");
    expect(attentionKind(po({ status: "shipped" }), "2026-12-01")).toBeNull();
  });
  it("is over when more than ordered arrived", () => {
    expect(attentionKind(po({ status: "confirmed", lines: [line({ receivedQty: 1230 })] }), "2026-12-01")).toBe("over");
  });
});

describe("transitions", () => {
  it("follows the lifecycle for sourcing and founder only", () => {
    expect(canTransition(po(), "sent", sourcing)).toBe(true);
    expect(canTransition(po(), "sent", designer)).toBe(false);
    expect(canTransition(po(), "confirmed", founder)).toBe(false);
    expect(canTransition(po({ status: "sent" }), "confirmed", founder)).toBe(true);
    expect(canTransition(po({ status: "partly-received" }), "closed", sourcing)).toBe(true);
  });
  it("cancels only from draft, sent or confirmed", () => {
    for (const s of ["draft", "sent", "confirmed"] as const) expect(canTransition(po({ status: s }), "cancelled", founder)).toBe(true);
    for (const s of ["in-production", "shipped", "partly-received", "received", "closed"] as const)
      expect(canTransition(po({ status: s }), "cancelled", founder)).toBe(false);
  });
  it("applyTransition adds a history entry and throws on an illegal move", () => {
    const next = applyTransition(po(), "sent", sourcing, "2026-12-10T09:00:00.000Z");
    expect(next.status).toBe("sent");
    expect(next.history[0]).toEqual({ at: "2026-12-10T09:00:00.000Z", by: "Aditi Rao", text: "Sent to the supplier" });
    expect(() => applyTransition(po(), "closed", founder, "t")).toThrow();
  });
});

describe("price edit permission", () => {
  it("lets a raiser edit price on a draft, and only the founder afterwards", () => {
    expect(canEditPrice(po(), sourcing)).toBe(true);
    expect(canEditPrice(po(), designer)).toBe(false);
    expect(canEditPrice(po({ status: "sent" }), sourcing)).toBe(false);
    expect(canEditPrice(po({ status: "sent" }), founder)).toBe(true);
  });
});

describe("isEditable", () => {
  it("is false once received, closed or cancelled", () => {
    expect(isEditable(po({ status: "partly-received" }))).toBe(true);
    for (const s of ["received", "closed", "cancelled"] as const) expect(isEditable(po({ status: s }))).toBe(false);
  });
  it("flags an over-delivery on a received order", () => {
    expect(attentionKind(po({ status: "received", lines: [line({ receivedQty: 1230 })] }), "2026-12-01")).toBe("over");
  });
});

describe("sampleGateBlocks", () => {
  it("lists flagged materials without an approved sample", () => {
    const p = po({ lines: [line(), line({ id: "l2", materialId: "m2" }), line({ id: "l3", materialId: "m2" })] });
    const flagged = (id: string) => id !== "mat-jer-ember";
    expect(sampleGateBlocks(p, flagged, () => false)).toEqual(["m2"]);
    expect(sampleGateBlocks(p, flagged, (id) => id === "m2")).toEqual([]);
  });
});

describe("schema", () => {
  it("rejects a PO with no lines", () => {
    expect(PurchaseOrderSchema.safeParse(po({ lines: [] })).success).toBe(false);
    expect(PurchaseOrderSchema.safeParse(po()).success).toBe(true);
  });
});

describe("recordLateReason", () => {
  const late = () => po({ status: "confirmed" });
  it("records the reason and a history entry on a late order", () => {
    const r = recordLateReason(late(), { reason: "transport" }, sourcing, "2026-12-10T09:00:00", "2026-12-10");
    expect(r.late).toEqual({ reason: "transport", note: undefined, at: "2026-12-10T09:00:00", by: "Aditi Rao" });
    expect(r.history[0].text).toBe("Late: Transport");
  });
  it("refuses an order that is not late, with a sentence", () => {
    expect(() => recordLateReason(late(), { reason: "transport" }, sourcing, "2026-12-01T09:00:00", "2026-12-01")).toThrow("PO-IN-000212 is not late");
  });
  it("uses the local date, not the UTC timestamp: 00:30 IST on the 6th is still the 5th in UTC", () => {
    const o = po({ status: "confirmed" }); // due 2026-12-05
    const at = "2026-12-05T19:00:00.000Z"; // 00:30 IST on 2026-12-06
    expect(recordLateReason(o, { reason: "transport" }, sourcing, at, "2026-12-06").late?.reason).toBe("transport");
    expect(() => recordLateReason(o, { reason: "transport" }, sourcing, at, "2026-12-05")).toThrow(/not late/);
  });
  it("needs a note for Other", () => {
    expect(() => recordLateReason(late(), { reason: "other", note: " " }, sourcing, "2026-12-10T09:00:00", "2026-12-10")).toThrow(/Other/);
    expect(recordLateReason(late(), { reason: "other", note: "Strike" }, sourcing, "2026-12-10T09:00:00", "2026-12-10").history[0].text).toBe("Late: Other (Strike)");
  });
  it("an order without the field still parses", () => expect(PurchaseOrderSchema.safeParse(po()).success).toBe(true));
});

describe("changeOrder", () => {
  const user = { id: "u", name: "Aditi", roleId: "sourcing" } as never;
  const sent = po({ status: "sent", lines: [line({ dueDate: "2026-12-12" })], approvedTotalInr: 0 });
  const moved = { lines: [line({ dueDate: "2026-12-20" })] };
  const rules = [{ id: "r", document: "po", minValueInr: 0, levels: ["founder"] }] as never;
  it("records a moved due date with its reason and asks for no new approval", () => {
    const next = changeOrder(sent, moved, { reason: "supplier-asked" }, user, "t2", rules);
    expect(next.status).toBe("sent");
    expect(next.revision).toBe(1);
    expect(next.amendments).toEqual([{ version: 1, at: "t2", by: "Aditi", field: "Line 1 due date", from: "2026-12-12", to: "2026-12-20", reason: "supplier-asked" }]);
    expect(next.history[0].text).toBe("Changed the order (revision 1): Supplier asked");
  });
  it("refuses a missing reason, or Other without a note", () => {
    expect(changeProblem(undefined)).toBe("Choose a reason");
    expect(() => changeOrder(sent, moved, undefined, user, "t2", rules)).toThrow("Choose a reason");
    expect(() => changeOrder(sent, moved, { reason: "other", note: " " }, user, "t2", rules)).toThrow("Add a note when the reason is Other");
  });
  it("asks nothing of a draft", () => expect(changeOrder(po(), { lines: [line()] }, undefined, user, "t2", rules).history[0].text).toBe("Changed the order"));
  it("keeps the reason of a notes-only change in the history, leaving older amendments alone", () => {
    const old = { version: 1, at: "t1", by: "A", field: "Line 1 rate", from: "1", to: "2" };
    const next = changeOrder({ ...sent, amendments: [old] }, { lines: sent.lines, notes: "Two lots." }, { reason: "other", note: "Asked by phone" }, user, "t2", rules);
    expect(next.history[0].text).toBe("Changed the order: Other (Asked by phone)");
    expect(next.amendments).toEqual([old]);
  });
});
