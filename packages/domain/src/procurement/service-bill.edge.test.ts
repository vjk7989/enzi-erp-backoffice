import { describe, expect, it } from "vitest";
import type { FxRate, Material, Supplier } from "../masters";
import type { ApprovalRule } from "./approvals";
import type { Actor } from "./purchase-order";
import { billWithoutPo, type BillDeps, type BillInput } from "./service-bill";

// E14.3 edge cases: R6 money guards (approval boundary incl. GST, paisa rounding, fx), refs, dates, MSME, lines.
const AT = "2026-12-10T10:00:00.000Z";
const TODAY = "2026-12-10";
const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: `${role} user`, role });

const supplier = (over: Partial<Supplier> = {}): Supplier => ({
  id: "sup-pack",
  createdAt: AT,
  updatedAt: AT,
  name: "Pack Vendor",
  kind: "packaging",
  country: "India",
  currency: "INR",
  paymentTerms: "Net 30 days",
  contacts: [],
  status: "active",
  rating: 4,
  msme: "small",
  ...over,
});
const SGD_SUP = supplier({ id: "sup-sg", name: "SG Vendor", country: "Singapore", currency: "SGD", msme: undefined });

const rule = (over: Partial<ApprovalRule> = {}): ApprovalRule => ({
  id: "r-po",
  createdAt: AT,
  updatedAt: AT,
  document: "po",
  name: "Above 2 lakh",
  minValueInr: 200000,
  levels: ["founder"],
  active: true,
  ...over,
});

type Mat = Pick<Material, "kind" | "name" | "expenseAccount" | "uom">;
const MATS: Record<string, Mat> = {
  "svc-design": { kind: "service", name: "Packaging design", expenseAccount: "6410", uom: "pcs" },
  "svc-courier": { kind: "service", name: "Courier", expenseAccount: "6420", uom: "pcs" },
  "trim-button": { kind: "trim", name: "Horn button", expenseAccount: undefined, uom: "pcs" },
};

const deps = (over: Partial<BillDeps> = {}): BillDeps => ({
  rules: [rule()],
  materialOf: (id) => MATS[id],
  existingInvoices: [],
  poNumbers: ["PO-IN-000300"],
  invoiceNumbers: ["INV-000040"],
  rates: [],
  today: TODAY,
  ...over,
});
type Line = BillInput["lines"][number];
const line = (over: Partial<Line> = {}): Line => ({ materialId: "svc-design", qty: 1, rate: 1000, taxPct: 18, ...over });
const input = (over: Partial<BillInput> = {}): BillInput => ({
  companyId: "co-in",
  supplier: supplier(),
  supplierRef: "PV/77",
  billDate: "2026-12-09",
  dueDate: "2027-01-08",
  deliverToId: "loc-hq",
  lines: [line()],
  ...over,
});
const run = (i: BillInput = input(), d: BillDeps = deps(), role: Actor["role"] = "sourcing") => billWithoutPo(i, { user: actor(role), at: AT }, d);
const error = (r: ReturnType<typeof run>) => (r.ok ? "ok" : r.error);
const ok = (r: ReturnType<typeof run>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const needsApproval = (amount: string, levels = "founder") =>
  `This bill comes to ₹${amount} with GST, which needs approval (${levels}). Raise a service order and send it for approval instead.`;

describe("billWithoutPo approval boundary (total incl. GST vs the ₹2,00,000 rule)", () => {
  it("refuses a bill exactly at ₹2,00,000 with GST and allows one rupee under", () => {
    // 1,90,476.19 + 5% (9,523.81) = 2,00,000.00 ; 1,90,475.24 + 5% (9,523.76) = 1,99,999.00
    expect(error(run(input({ lines: [line({ rate: 190476.19, taxPct: 5 })] })))).toBe(needsApproval("2,00,000"));
    const under = ok(run(input({ lines: [line({ rate: 190475.24, taxPct: 5 })] })));
    expect(under.po.approvedTotalInr).toBe(199999);
  });

  it("sums mixed GST slabs across lines for the guard: at the limit refused, one rupee under allowed", () => {
    // 1,00,000 @18% = 1,18,000 ; 78,095.24 @5% = 82,000.00 -> 2,00,000
    const at = [line({ rate: 100000, taxPct: 18 }), line({ materialId: "svc-courier", rate: 78095.24, taxPct: 5 })];
    expect(error(run(input({ lines: at })))).toBe(needsApproval("2,00,000"));
    // 78,094.29 @5% = 81,999.00 -> 1,99,999
    const under = [line({ rate: 100000, taxPct: 18 }), line({ materialId: "svc-courier", rate: 78094.29, taxPct: 5 })];
    expect(ok(run(input({ lines: under }))).po.approvedTotalInr).toBe(199999);
  });

  it("the guard is on the total with GST, not the subtotal: 1,70,000 before GST is refused", () => {
    expect(error(run(input({ lines: [line({ rate: 170000, taxPct: 18 })] })))).toBe(needsApproval("2,00,600"));
  });

  it("names every level of a multi-level rule joined with 'then'; an inactive rule does not apply", () => {
    const twoLevels = deps({ rules: [rule({ levels: ["finance", "founder"] })] });
    expect(error(run(input({ lines: [line({ rate: 200000, taxPct: 0 })] }), twoLevels))).toBe(needsApproval("2,00,000", "finance then founder"));
    expect(run(input({ lines: [line({ rate: 200000, taxPct: 0 })] }), deps({ rules: [rule({ active: false })] })).ok).toBe(true);
  });

  it("applies the INR limit to a foreign bill at the latest rate: SGD 3,225.81 × 62 refused, SGD 3,225.79 allowed", () => {
    const rates: FxRate[] = [
      { id: "fx-old", createdAt: AT, updatedAt: AT, date: "2026-10-01", from: "SGD", to: "INR", rate: 60 },
      { id: "fx-new", createdAt: AT, updatedAt: AT, date: "2026-12-01", from: "SGD", to: "INR", rate: 62 },
    ];
    const sg = (rate: number) => input({ supplier: SGD_SUP, companyId: "co-sg", deliverToId: "loc-sg", lines: [line({ rate, taxPct: 0 })] });
    expect(error(run(sg(3225.81), deps({ rates })))).toBe(needsApproval("2,00,000"));
    const r = ok(run(sg(3225.79), deps({ rates, poNumbers: ["PO-SG-000009", "PO-IN-000300"] })));
    expect(r.po).toMatchObject({ currency: "SGD", fxRate: 62, approvedTotalInr: 199999, number: "PO-SG-000010", deliverToId: "loc-sg" });
  });
});

describe("billWithoutPo money on the built record", () => {
  it("rounds each line to the paisa across mixed slabs and copies each line's own account", () => {
    const lines = [
      line({ qty: 3, rate: 333.33, taxPct: 18 }), // 999.99 + 180.00
      line({ materialId: "svc-courier", qty: 1, rate: 4.25, taxPct: 18 }), // 4.25 + 0.77
      line({ materialId: "svc-courier", qty: 2, rate: 0.55, taxPct: 5 }), // 1.10 + 0.06
      line({ qty: 1, rate: 100, taxPct: 0 }), // 100 + 0
    ];
    const r = ok(run(input({ lines })));
    // 1,105.34 + 180.83 = 1,286.17 -> ₹1,286
    expect(r.po.approvedTotalInr).toBe(1286);
    expect(r.po.lines.map((l) => [l.id, l.accountCode, l.taxPct, l.receivedQty, l.invoicedQty])).toEqual([
      ["PO-IN-000301-L1", "6410", 18, 3, 3],
      ["PO-IN-000301-L2", "6420", 18, 1, 1],
      ["PO-IN-000301-L3", "6420", 5, 2, 2],
      ["PO-IN-000301-L4", "6410", 0, 1, 1],
    ]);
    expect(r.invoice.lines.map((l) => [l.poLineId, l.qty, l.rate])).toEqual([
      ["PO-IN-000301-L1", 3, 333.33],
      ["PO-IN-000301-L2", 1, 4.25],
      ["PO-IN-000301-L3", 2, 0.55],
      ["PO-IN-000301-L4", 1, 100],
    ]);
  });

  it("accepts a fractional quantity and keeps it as received and invoiced", () => {
    const r = ok(run(input({ lines: [line({ qty: 0.5, rate: 2000 })] })));
    expect(r.po.lines[0]).toMatchObject({ qty: 0.5, receivedQty: 0.5, invoicedQty: 0.5 });
    expect(r.po.approvedTotalInr).toBe(1180);
  });
});

describe("billWithoutPo fx", () => {
  it("refuses a foreign supplier without a rate, even when other currencies have one", () => {
    const usdOnly: FxRate[] = [{ id: "fx-usd", createdAt: AT, updatedAt: AT, date: "2026-12-01", from: "USD", to: "INR", rate: 83 }];
    const eur = supplier({ id: "sup-eu", name: "EU Vendor", country: "Italy", currency: "EUR", msme: undefined });
    expect(error(run(input({ supplier: eur, lines: [line({ taxPct: 0 })] }), deps({ rates: usdOnly })))).toBe("Add the EUR→INR rate first.");
  });

  it("uses the inverse of an INR→CCY rate when that is the only one", () => {
    const inverse: FxRate[] = [{ id: "fx-inv", createdAt: AT, updatedAt: AT, date: "2026-12-01", from: "INR", to: "SGD", rate: 0.0125 }];
    const r = ok(run(input({ supplier: SGD_SUP, lines: [line({ rate: 10, taxPct: 0 })] }), deps({ rates: inverse })));
    expect(r.po).toMatchObject({ fxRate: 80, approvedTotalInr: 800 });
  });
});

describe("billWithoutPo supplier ref", () => {
  it("refuses the same supplier's ref with spaces and another case, and stores the trimmed ref", () => {
    const existing = [{ supplierId: "sup-pack", supplierRef: " pv/77 " }];
    expect(error(run(input({ supplierRef: "  PV/77  " }), deps({ existingInvoices: existing })))).toBe("This supplier invoice number is already recorded.");
    const r = ok(run(input({ supplierRef: "  PV/77  " }), deps({ existingInvoices: [{ supplierId: "sup-other", supplierRef: "PV/77" }] })));
    expect(r.invoice.supplierRef).toBe("PV/77");
    expect(r.po.purpose).toBe("Bill PV/77");
  });

  it("does not treat a ref that only contains the existing one as a duplicate", () => {
    expect(run(input({ supplierRef: "PV/77-A" }), deps({ existingInvoices: [{ supplierId: "sup-pack", supplierRef: "PV/77" }] })).ok).toBe(true);
  });
});

describe("billWithoutPo dates", () => {
  it("allows a bill dated today and refuses one dated tomorrow", () => {
    expect(run(input({ billDate: TODAY, dueDate: "2027-01-09" })).ok).toBe(true);
    expect(error(run(input({ billDate: "2026-12-11", dueDate: "2027-01-10" })))).toBe("A bill cannot be dated after today.");
  });

  it("allows a due date equal to the bill date and refuses one day before", () => {
    const r = ok(run(input({ billDate: "2026-12-09", dueDate: "2026-12-09" })));
    expect(r.invoice).toMatchObject({ invoiceDate: "2026-12-09", dueDate: "2026-12-09" });
    expect(error(run(input({ billDate: "2026-12-09", dueDate: "2026-12-08" })))).toBe("The due date cannot be before the bill date.");
  });

  it("caps a micro supplier with no 'Net N' terms at 15 days from the bill date", () => {
    const micro = supplier({ name: "Micro Vendor", msme: "micro", paymentTerms: "On delivery" });
    expect(run(input({ supplier: micro, dueDate: "2026-12-24" })).ok).toBe(true);
    expect(error(run(input({ supplier: micro, dueDate: "2026-12-25" })))).toBe(
      "Micro Vendor is a micro enterprise (MSME), so pay by 2026-12-24: 15 days after the goods arrived on 2026-12-09.",
    );
  });

  it("puts no MSME limit on a medium or a foreign supplier", () => {
    expect(run(input({ supplier: supplier({ msme: "medium" }), dueDate: "2027-03-09" })).ok).toBe(true);
    const rates: FxRate[] = [{ id: "fx", createdAt: AT, updatedAt: AT, date: "2026-12-01", from: "SGD", to: "INR", rate: 62 }];
    expect(run(input({ supplier: SGD_SUP, dueDate: "2027-03-09", lines: [line({ taxPct: 0 })] }), deps({ rates })).ok).toBe(true);
  });
});

describe("billWithoutPo lines and who", () => {
  it.each([
    ["negative quantity", { qty: -1 }, "Enter a quantity above zero"],
    ["empty quantity (NaN)", { qty: Number.NaN }, "Enter a quantity above zero"],
    ["negative rate", { rate: -0.01 }, "Enter a rate above zero."],
    ["empty rate (NaN)", { rate: Number.NaN }, "Enter a rate above zero."],
  ] as const)("refuses a %s", (_label, patch, sentence) => {
    expect(error(run(input({ lines: [line(patch)] })))).toBe(sentence);
  });

  it("refuses a goods material on a later line and an unknown material, naming it", () => {
    expect(error(run(input({ lines: [line(), line({ materialId: "trim-button" })] })))).toBe("Horn button is not a service; a service order only takes services.");
    expect(error(run(input({ lines: [line({ materialId: "mat-gone" })] })))).toBe("mat-gone is not a service; a service order only takes services.");
  });

  it("checks the role before the supplier: a designer on an on-hold supplier gets the role sentence; finance and the founder may record", () => {
    expect(error(run(input({ supplier: supplier({ status: "on-hold" }) }), deps(), "designer"))).toBe("Only sourcing, finance or the founder can record a bill.");
    expect(run(input(), deps(), "finance").ok).toBe(true);
    expect(run(input(), deps(), "founder").ok).toBe(true);
    expect(error(run(input(), deps(), "warehouse"))).toBe("Only sourcing, finance or the founder can record a bill.");
  });

  it("writes the acting user's name into both history lines", () => {
    const r = ok(run(input(), deps(), "finance"));
    expect(r.po.ownerId).toBe("u-finance");
    expect(r.po.history[0]).toMatchObject({ at: AT, by: "finance user" });
    expect(r.invoice.history[0]).toMatchObject({ at: AT, by: "finance user", text: "finance user recorded the bill PV/77 without a purchase order." });
  });
});
