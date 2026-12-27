import { describe, expect, it } from "vitest";

import { USER_ROLES } from "../masters";
import {
  allocate,
  editRefusal,
  LandedChargeSchema,
  LandedCostSchema,
  newLandedCostRefusal,
  postLandedCostRecord,
  type LandedCharge,
  type LandedCost,
  type LandedCostAllocation,
  type ReceiptLine,
  type Share,
} from "./landed-cost";

// Written from the S6.5 AC and ADR-059 (+ addendum 1), not read back from the code.
const at = "2026-12-14T10:00:00Z";
const ch = (kind: LandedCharge["kind"], amount: number, currency = "INR", payerCompanyId = "co-in"): LandedCharge => ({ kind, amount, currency, payerCompanyId });
const line = (lineId: string, valueMinor: number, weightKg: number | undefined, skus: ReceiptLine["skus"] = [{ skuId: `${lineId}-s`, qty: 1 }]): ReceiptLine =>
  weightKg === undefined ? { lineId, valueMinor, skus } : { lineId, valueMinor, weightKg, skus };
const lc = (over: Partial<LandedCost> = {}): LandedCost => ({
  id: "1", createdAt: "", updatedAt: "", number: "LC-0001", receiptId: "r1", charges: [ch("freight", 1000)], lineWeights: { a: 10 }, status: "draft", history: [], ...over,
});

const ok = (r: ReturnType<typeof allocate>): LandedCostAllocation => {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const pick = (shares: Share[], kind: string, currency = "INR") => shares.filter((s) => s.kind === kind && s.currency === currency);
const perLine = (a: LandedCostAllocation, kind: string, currency = "INR") =>
  a.lines.map((l) => pick(l.shares, kind, currency).reduce((n, s) => n + s.amount, 0));
const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);

describe("LandedCostSchema (AC1)", () => {
  const good = lc({ charges: [ch("freight", 1), ch("insurance", 2), ch("duty", 3), ch("other", 4), ch("import-igst", 5)] });
  it("accepts every charge kind, draft and posted", () => {
    expect(LandedCostSchema.safeParse(good).success).toBe(true);
    expect(LandedCostSchema.safeParse({ ...good, status: "posted" }).success).toBe(true);
    expect(LandedCostSchema.safeParse({ ...good, charges: [], lineWeights: {} }).success).toBe(true);
  });
  it("number must start with LC-", () => {
    for (const number of ["", "LC", "lc-1", "XLC-1", " LC-1"]) expect(LandedCostSchema.safeParse({ ...good, number }).success, number).toBe(false);
    expect(LandedCostSchema.safeParse({ ...good, number: "LC-" }).success).toBe(true);
  });
  it("receiptId required, status only draft|posted, weights not negative", () => {
    expect(LandedCostSchema.safeParse({ ...good, receiptId: "" }).success).toBe(false);
    expect(LandedCostSchema.safeParse({ ...good, status: "cancelled" }).success).toBe(false);
    expect(LandedCostSchema.safeParse({ ...good, lineWeights: { a: -0.001 } }).success).toBe(false);
    expect(LandedCostSchema.safeParse({ ...good, lineWeights: { a: 0 } }).success).toBe(true);
  });
  it("kind and payer are required", () => {
    const { kind: _k, ...noKind } = ch("duty", 1);
    const { payerCompanyId: _p, ...noPayer } = ch("duty", 1);
    expect(LandedChargeSchema.safeParse(noKind).success).toBe(false);
    expect(LandedChargeSchema.safeParse({ ...noKind, kind: "customs" }).success).toBe(false);
    expect(LandedChargeSchema.safeParse(noPayer).success).toBe(false);
    expect(LandedChargeSchema.safeParse(ch("duty", 1, "INR", "")).success).toBe(false);
    expect(LandedChargeSchema.safeParse(ch("duty", 1, "")).success).toBe(false);
  });
  it("amount is whole minor units above zero (boundary 0/1, fractions)", () => {
    expect(LandedChargeSchema.safeParse(ch("duty", 1)).success).toBe(true);
    for (const a of [0, -1, 1.5, Number.NaN]) expect(LandedChargeSchema.safeParse(ch("duty", a)).success, String(a)).toBe(false);
  });
});

describe("allocate: spreading (AC2)", () => {
  it("worked case: 10,000.00 freight over 10/20/30 kg sums exactly (1666.66... rounding)", () => {
    const a = ok(allocate([line("a", 1, 10), line("b", 1, 20), line("c", 1, 30)], [ch("freight", 1_000_000)]));
    const got = perLine(a, "freight");
    expect(sum(got)).toBe(1_000_000);
    expect(got).toEqual([166_667, 333_333, 500_000]);
  });
  it("insurance goes by weight, not value (addendum 1)", () => {
    const a = ok(allocate([line("a", 900, 1), line("b", 100, 3)], [ch("insurance", 400)]));
    expect(perLine(a, "insurance")).toEqual([100, 300]);
  });
  it("duty and other go by value, not weight", () => {
    const a = ok(allocate([line("a", 900, 1), line("b", 100, 3)], [ch("duty", 1000), ch("other", 10)]));
    expect(perLine(a, "duty")).toEqual([900, 100]);
    expect(perLine(a, "other")).toEqual([9, 1]);
  });
  it("kg are scaled to grams: 0.0004 kg counts as 0 g, 0.0005 kg as 1 g", () => {
    const a = ok(allocate([line("a", 1, 0.0004), line("b", 1, 0.001)], [ch("freight", 100)]));
    expect(perLine(a, "freight")).toEqual([0, 100]);
    const b = ok(allocate([line("a", 1, 0.0005), line("b", 1, 0.002)], [ch("freight", 300)]));
    expect(perLine(b, "freight")).toEqual([100, 200]);
  });
  it("sub-gram weights on every line count as no weight", () => {
    expect(allocate([line("a", 1, 0.0004), line("b", 1, 0.0001)], [ch("freight", 100)])).toEqual({ ok: false, error: "Enter the weight of each line." });
  });
  it("a line with no weight while others have one gets no freight", () => {
    const a = ok(allocate([line("a", 1, undefined), line("b", 1, 5), line("c", 1, 0)], [ch("freight", 99)]));
    expect(perLine(a, "freight")).toEqual([0, 99, 0]);
  });
  it("1 paisa over 3 equal lines lands on one line only", () => {
    const a = ok(allocate([line("a", 5, 1), line("b", 5, 1), line("c", 5, 1)], [ch("freight", 1), ch("duty", 1)]));
    expect(perLine(a, "freight")).toEqual([1, 0, 0]);
    expect(perLine(a, "duty")).toEqual([1, 0, 0]);
  });
  it("two freight charges in different currencies stay separate; same kind+currency is summed", () => {
    const a = ok(allocate([line("a", 1, 1), line("b", 1, 3)], [ch("freight", 100), ch("freight", 40, "USD"), ch("freight", 300)]));
    expect(perLine(a, "freight", "INR")).toEqual([100, 300]);
    expect(perLine(a, "freight", "USD")).toEqual([10, 30]);
    for (const l of a.lines) {
      expect(pick(l.shares, "freight", "INR")).toHaveLength(1);
      expect(pick(l.shares, "freight", "USD")).toHaveLength(1);
      expect(l.shares).toHaveLength(2);
    }
  });
  it("splits each line share over its SKUs by quantity, exactly", () => {
    const a = ok(allocate([line("a", 100, 1, [{ skuId: "x", qty: 1 }, { skuId: "y", qty: 2 }, { skuId: "z", qty: 3 }])], [ch("duty", 600), ch("freight", 7)]));
    const l = a.lines[0]!;
    expect(l.skus.map((s) => pick(s.shares, "duty")[0]!.amount)).toEqual([100, 200, 300]);
    expect(sum(l.skus.map((s) => pick(s.shares, "freight")[0]!.amount))).toBe(7);
  });
  it("1 unit of money over many SKUs goes to one SKU", () => {
    const skus = Array.from({ length: 7 }, (_, i) => ({ skuId: `s${i}`, qty: 1 }));
    const a = ok(allocate([line("a", 1, 1, skus)], [ch("freight", 1)]));
    const got = a.lines[0]!.skus.map((s) => s.shares[0]!.amount);
    expect(sum(got)).toBe(1);
    expect(got.filter((x) => x === 1)).toHaveLength(1);
  });
  it("many lines and SKUs: every charge and every line sums exactly, shares within one unit of exact", () => {
    const lines = Array.from({ length: 60 }, (_, i) =>
      line(`l${i}`, (i * 7919) % 100_003, ((i * 37) % 17) / 3, Array.from({ length: (i % 5) + 1 }, (_, j) => ({ skuId: `l${i}s${j}`, qty: ((i + j) % 9) + 1 }))),
    );
    const charges = [ch("freight", 9_876_543), ch("insurance", 12_345), ch("duty", 1_000_003), ch("other", 61), ch("freight", 777, "USD")];
    const a = ok(allocate(lines, charges));
    const totalValue = sum(lines.map((l) => l.valueMinor));
    const grams = lines.map((l) => Math.round((l.weightKg ?? 0) * 1000));
    const totalGrams = sum(grams);
    for (const [kind, cur, amount] of [["freight", "INR", 9_876_543], ["insurance", "INR", 12_345], ["duty", "INR", 1_000_003], ["other", "INR", 61], ["freight", "USD", 777]] as const) {
      const got = perLine(a, kind, cur);
      expect(sum(got), `${kind} ${cur}`).toBe(amount);
      got.forEach((g, i) => {
        const exact = kind === "duty" || kind === "other" ? (amount * lines[i]!.valueMinor) / totalValue : (amount * grams[i]!) / totalGrams;
        expect(Math.abs(g - exact), `${kind} ${cur} line ${i}`).toBeLessThan(1);
      });
    }
    a.lines.forEach((l) => {
      l.shares.forEach((s, k) => expect(sum(l.skus.map((x) => x.shares[k]!.amount))).toBe(s.amount));
    });
  });
  it("huge amounts at the safe-integer limit still sum exactly", () => {
    const a = ok(allocate([line("a", 1, 1), line("b", 2, 2), line("c", 3, 3)], [ch("freight", Number.MAX_SAFE_INTEGER), ch("duty", Number.MAX_SAFE_INTEGER - 1)]));
    expect(sum(perLine(a, "freight"))).toBe(Number.MAX_SAFE_INTEGER);
    expect(sum(perLine(a, "duty"))).toBe(Number.MAX_SAFE_INTEGER - 1);
  });
  it("same kind+currency adding past the safe limit is refused, not thrown", () => {
    const big = Math.floor(Number.MAX_SAFE_INTEGER / 2) + 1;
    let r: ReturnType<typeof allocate> | undefined;
    expect(() => {
      r = allocate([line("a", 1, 1)], [ch("freight", big), ch("freight", big)]);
    }).not.toThrow();
    expect(r?.ok).toBe(false);
  });
  it("an amount past the safe limit is refused", () => {
    expect(allocate([line("a", 1, 1)], [ch("duty", Number.MAX_SAFE_INTEGER + 2)]).ok).toBe(false);
  });
  it("no charges → empty shares; no lines and no charges → nothing", () => {
    const a = ok(allocate([line("a", 1, 1)], []));
    expect(a).toEqual({ lines: [{ lineId: "a", shares: [], skus: [{ skuId: "a-s", shares: [] }] }], igst: [] });
    expect(ok(allocate([], []))).toEqual({ lines: [], igst: [] });
  });
  it("duplicate lineIds and skuIds are kept as separate rows (not merged)", () => {
    const a = ok(allocate([line("a", 1, 1, [{ skuId: "s", qty: 1 }, { skuId: "s", qty: 1 }]), line("a", 1, 1)], [ch("freight", 4)]));
    expect(a.lines.map((l) => l.lineId)).toEqual(["a", "a"]);
    expect(perLine(a, "freight")).toEqual([2, 2]);
    expect(a.lines[0]!.skus.map((s) => s.shares[0]!.amount)).toEqual([1, 1]);
  });
  it("does not change its inputs", () => {
    const lines = [line("a", 10, 1), line("b", 30, 3)];
    const charges = [ch("freight", 101), ch("import-igst", 5)];
    const before = JSON.stringify({ lines, charges });
    allocate(Object.freeze(lines.map((l) => Object.freeze({ ...l, skus: Object.freeze(l.skus) }))) as readonly ReceiptLine[], Object.freeze(charges));
    allocate(lines, charges);
    expect(JSON.stringify({ lines, charges })).toBe(before);
  });
});

describe("allocate: import IGST (AC3)", () => {
  it("never goes into cost, even with zero weights and values", () => {
    const a = ok(allocate([line("a", 0, 0)], [ch("import-igst", 500)]));
    expect(a.lines[0]!.shares).toEqual([]);
    expect(a.lines[0]!.skus[0]!.shares).toEqual([]);
    expect(a.igst).toEqual([{ payerCompanyId: "co-in", currency: "INR", amount: 500 }]);
  });
  it("is totalled per payer (and currency) with two payers", () => {
    const a = ok(allocate([line("a", 1, 1)], [ch("import-igst", 100), ch("import-igst", 7, "INR", "co-sg"), ch("import-igst", 50), ch("import-igst", 3, "USD"), ch("freight", 9)]));
    expect([...a.igst].sort((x, y) => `${x.payerCompanyId}${x.currency}`.localeCompare(`${y.payerCompanyId}${y.currency}`))).toEqual([
      { payerCompanyId: "co-in", currency: "INR", amount: 150 },
      { payerCompanyId: "co-in", currency: "USD", amount: 3 },
      { payerCompanyId: "co-sg", currency: "INR", amount: 7 },
    ]);
    expect(perLine(a, "freight")).toEqual([9]);
    expect(a.lines[0]!.shares.some((s) => (s.kind as string) === "import-igst")).toBe(false);
  });
});

describe("allocate: refusals (AC4)", () => {
  const W = "Enter the weight of each line.";
  const V = "Enter the value of each line.";
  it("freight or insurance with all weights 0 or missing", () => {
    for (const kind of ["freight", "insurance"] as const) {
      expect(allocate([line("a", 5, 0), line("b", 5, undefined)], [ch(kind, 1)])).toEqual({ ok: false, error: W });
      expect(allocate([line("a", 5, undefined)], [ch(kind, 1)])).toEqual({ ok: false, error: W });
    }
  });
  it("value-based charge with all values 0", () => {
    for (const kind of ["duty", "other"] as const) expect(allocate([line("a", 0, 5), line("b", 0, 5)], [ch(kind, 1)])).toEqual({ ok: false, error: V });
  });
  it("weights don't rescue a value charge and values don't rescue a weight charge", () => {
    expect(allocate([line("a", 0, 5)], [ch("freight", 1), ch("duty", 1)])).toEqual({ ok: false, error: V });
    expect(allocate([line("a", 5, 0)], [ch("duty", 1), ch("freight", 1)])).toEqual({ ok: false, error: W });
  });
  it("one line with value 0 among others is fine (boundary)", () => {
    expect(perLine(ok(allocate([line("a", 0, 1), line("b", 1, 1)], [ch("duty", 10)])), "duty")).toEqual([0, 10]);
  });
  it("a charge of zero or less (boundary 0/1)", () => {
    for (const a of [0, -1, 0.5]) expect(allocate([line("a", 1, 1)], [ch("freight", 1), ch("duty", a)]).ok, String(a)).toBe(false);
    expect(allocate([line("a", 1, 1)], [ch("duty", 1)]).ok).toBe(true);
  });
  it("a line with no SKUs, even beside good lines", () => {
    expect(allocate([line("a", 1, 1), line("b", 1, 1, [])], [ch("duty", 1)])).toEqual({ ok: false, error: "Every line needs at least one SKU." });
    expect(allocate([line("b", 1, 1, [])], []).ok).toBe(false);
  });
  it("a bad SKU quantity: 0, negative, more than 3 decimals, NaN, unsafe", () => {
    for (const qty of [0, -1, 1.0005, 0.0004, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2]) {
      expect(allocate([line("a", 1, 1, [{ skuId: "x", qty: 1 }, { skuId: "y", qty }])], [ch("duty", 1)]).ok, String(qty)).toBe(false);
    }
    for (const qty of [1, 1.5, 0.001, 234.783]) expect(allocate([line("a", 1, 1, [{ skuId: "y", qty }])], [ch("duty", 1)]).ok, String(qty)).toBe(true);
  });
  it("E40.1: quantities in thousandths share a charge in proportion, with an exact sum", () => {
    // 21.739 : 65.217 is 1 : 3, so 1,001 splits 250.25 / 750.75 and the odd unit goes to the larger remainder
    const a = ok(allocate([line("a", 1, 1, [{ skuId: "x", qty: 21.739 }, { skuId: "y", qty: 65.217 }])], [ch("freight", 1001)]));
    expect(a.lines[0]!.skus.map((s) => sum(s.shares.map((x) => x.amount)))).toEqual([250, 751]);
  });
  it("a negative line value (boundary -1/0)", () => {
    expect(allocate([line("a", 10, 1), line("b", -1, 1)], [ch("freight", 1)])).toEqual({ ok: false, error: "A line value cannot be negative." });
    expect(allocate([line("a", 10, 1), line("b", 0, 1)], [ch("freight", 1)]).ok).toBe(true);
  });
  it("no lines at all with a cost charge is refused, not thrown", () => {
    expect(allocate([], [ch("freight", 1)]).ok).toBe(false);
    expect(allocate([], [ch("duty", 1)]).ok).toBe(false);
  });
  it("a non-number weight (NaN/Infinity) is refused, not thrown", () => {
    for (const w of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => allocate([line("a", 1, w), line("b", 1, 1)], [ch("freight", 10)]), String(w)).not.toThrow();
    }
  });
});

describe("posting and guards (AC5)", () => {
  const user = (role: (typeof USER_ROLES)[number]) => ({ id: "u", name: "Ravi", role });
  it("only finance and the founder may post", () => {
    const allowed = USER_ROLES.filter((role) => postLandedCostRecord(lc(), [lc()], { user: user(role), at }).ok).sort();
    expect(allowed).toEqual(["finance", "founder"]);
    const r = postLandedCostRecord(lc(), [], { user: user(USER_ROLES.find((x) => x !== "finance" && x !== "founder")!), at });
    expect(r).toEqual({ ok: false, error: "Only finance or the founder can post a landed cost." });
  });
  it("an inactive finance user or founder may not post", () => {
    for (const role of ["finance", "founder"] as const) {
      const inactive = { id: "u", name: "Ravi", role, status: "inactive" as const };
      expect(postLandedCostRecord(lc(), [], { user: inactive, at }).ok, role).toBe(false);
    }
  });
  it("posting a draft marks it posted and adds history, without changing the record", () => {
    const rec = lc({ history: [{ at: "x", by: "y", text: "made" }] });
    const r = postLandedCostRecord(rec, [rec], { user: user("finance"), at });
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.status).toBe("posted");
    expect(r.patch.history).toHaveLength(2);
    expect(r.patch.history[1]!.at).toBe(at);
    expect(rec.status).toBe("draft");
    expect(rec.history).toHaveLength(1);
  });
  it("double post is refused", () => {
    const posted = lc({ status: "posted" });
    expect(postLandedCostRecord(posted, [posted], { user: user("founder"), at })).toEqual({ ok: false, error: "LC-0001 is posted and cannot be edited." });
  });
  it("a posted landed cost cannot be edited; a draft can", () => {
    expect(editRefusal(lc({ status: "posted", number: "LC-0042" }))).toBe("LC-0042 is posted and cannot be edited.");
    expect(editRefusal(lc())).toBeUndefined();
  });
  it("one per receipt: second one refused on start and on post; other receipts unaffected", () => {
    const first = lc({ id: "1", number: "LC-0001" });
    const second = lc({ id: "2", number: "LC-0002" });
    expect(newLandedCostRefusal([first], "r1")).toBe("LC-0001 already covers this receipt; edit that one.");
    expect(newLandedCostRefusal([first], "r2")).toBeUndefined();
    expect(newLandedCostRefusal([], "r1")).toBeUndefined();
    expect(postLandedCostRecord(second, [first, second], { user: user("finance"), at })).toEqual({ ok: false, error: "LC-0001 already covers this receipt." });
    expect(postLandedCostRecord(second, [lc({ id: "3", receiptId: "r9" }), second], { user: user("finance"), at }).ok).toBe(true);
  });
  it("posting with no charges is refused", () => {
    expect(postLandedCostRecord(lc({ charges: [] }), [], { user: user("finance"), at }).ok).toBe(false);
  });
  it("posting an IGST-only landed cost is allowed (charges exist)", () => {
    expect(postLandedCostRecord(lc({ charges: [ch("import-igst", 5)] }), [], { user: user("founder"), at }).ok).toBe(true);
  });
});
