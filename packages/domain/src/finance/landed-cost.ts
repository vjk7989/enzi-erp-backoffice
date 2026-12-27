import { z } from "zod";

import { can } from "../access";
import { HistoryEntrySchema, historyEntry, recordFields, type Ctx, type Result } from "../procurement/requisition";
import { allocateUnits } from "./money";

export const CHARGE_KINDS = ["freight", "insurance", "duty", "other", "import-igst"] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];
/** Kinds that go into cost; import IGST is tax, never cost. */
export type CostKind = Exclude<ChargeKind, "import-igst">;

export const LandedChargeSchema = z.object({
  kind: z.enum(CHARGE_KINDS, { message: "Say what kind of charge this is" }),
  /** Minor units of `currency`. */
  amount: z.number().int().positive("A charge must be more than zero"),
  currency: z.string().min(1),
  payerCompanyId: z.string().min(1, "Say which company paid this charge"),
});
export type LandedCharge = z.infer<typeof LandedChargeSchema>;

export const LandedCostSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^LC-/, "Number starts with LC-"),
  receiptId: z.string().min(1),
  charges: z.array(LandedChargeSchema),
  /** Receipt line id → weight in kg. */
  lineWeights: z.record(z.string(), z.number().nonnegative()),
  status: z.enum(["draft", "posted"]),
  history: z.array(HistoryEntrySchema),
});
export type LandedCost = z.infer<typeof LandedCostSchema>;

export type ReceiptLine = {
  lineId: string;
  /** Value of the line in minor units of the receipt currency. */
  valueMinor: number;
  weightKg?: number;
  skus: { skuId: string; qty: number }[];
};

/** One share of one charge kind, in the currency the charge was paid in. */
export type Share = { kind: CostKind; currency: string; amount: number };
export type LandedCostAllocation = {
  lines: { lineId: string; shares: Share[]; skus: { skuId: string; shares: Share[] }[] }[];
  /** Import IGST, kept out of cost: total per payer and currency. */
  igst: { payerCompanyId: string; currency: string; amount: number }[];
};

const BY_WEIGHT: readonly ChargeKind[] = ["freight", "insurance"];

/** Quantities in stock have at most 3 decimals; they are split as whole thousandths. */
const thousandths = (qty: number) => Math.round(qty * 1000);

/** Freight and insurance are spread by weight (grams); duty and other by value (RULE-B4-25). Sums are exact. */
export function allocate(receiptLines: readonly ReceiptLine[], charges: readonly LandedCharge[]): Result<LandedCostAllocation> {
  if (receiptLines.some((l) => l.skus.length === 0)) return { ok: false, error: "Every line needs at least one SKU." };
  for (const l of receiptLines) {
    if (l.skus.some((s) => !(s.qty > 0) || !Number.isSafeInteger(thousandths(s.qty)) || thousandths(s.qty) / 1000 !== s.qty)) {
      return { ok: false, error: "Every SKU quantity must be above zero, with at most 3 decimals." };
    }
    if (!Number.isSafeInteger(l.valueMinor) || l.valueMinor < 0) return { ok: false, error: "A line value cannot be negative." };
  }
  if (charges.some((c) => !Number.isSafeInteger(c.amount) || c.amount <= 0)) {
    return { ok: false, error: "A charge must be more than zero." };
  }

  if (receiptLines.some((l) => l.weightKg !== undefined && (!Number.isFinite(l.weightKg) || l.weightKg < 0 || !Number.isSafeInteger(Math.round(l.weightKg * 1000))))) {
    return { ok: false, error: "Enter a valid weight for each line." };
  }
  const grams = receiptLines.map((l) => Math.round((l.weightKg ?? 0) * 1000));
  const values = receiptLines.map((l) => l.valueMinor);
  const totals = new Map<string, Share>();
  const igst = new Map<string, { payerCompanyId: string; currency: string; amount: number }>();
  for (const c of charges) {
    if (c.kind === "import-igst") {
      const k = `${c.payerCompanyId}|${c.currency}`;
      const cur = igst.get(k) ?? { payerCompanyId: c.payerCompanyId, currency: c.currency, amount: 0 };
      igst.set(k, { ...cur, amount: cur.amount + c.amount });
      if (!Number.isSafeInteger(cur.amount + c.amount)) return { ok: false, error: "The charges are too large." };
    } else {
      const k = `${c.kind}|${c.currency}`;
      const sum = (totals.get(k)?.amount ?? 0) + c.amount;
      if (!Number.isSafeInteger(sum)) return { ok: false, error: "The charges are too large." };
      totals.set(k, { kind: c.kind, currency: c.currency, amount: sum });
    }
  }

  const lines = receiptLines.map((l) => ({ lineId: l.lineId, shares: [] as Share[], skus: l.skus.map((s) => ({ skuId: s.skuId, shares: [] as Share[] })) }));
  try {
  for (const t of totals.values()) {
    const weights = BY_WEIGHT.includes(t.kind) ? grams : values;
    if (weights.every((w) => w === 0)) {
      return {
        ok: false,
        error: BY_WEIGHT.includes(t.kind) ? "Enter the weight of each line." : "Enter the value of each line.",
      };
    }
    const perLine = allocateUnits(weights, t.amount);
    receiptLines.forEach((l, i) => {
      const share = { kind: t.kind, currency: t.currency, amount: perLine[i]! };
      lines[i]!.shares.push(share);
      const perSku = allocateUnits(l.skus.map((s) => thousandths(s.qty)), share.amount);
      l.skus.forEach((_, j) => lines[i]!.skus[j]!.shares.push({ ...share, amount: perSku[j]! }));
    });
  }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "These charges cannot be allocated." };
  }
  return { ok: true, patch: { lines, igst: [...igst.values()] } };
}

/** The landed cost already kept for this receipt, if any. */
export const existingFor = (all: readonly LandedCost[], receiptId: string): LandedCost | undefined =>
  all.find((lc) => lc.receiptId === receiptId);

/** One sentence when a landed cost cannot be started for this receipt. */
export function newLandedCostRefusal(all: readonly LandedCost[], receiptId: string): string | undefined {
  const ex = existingFor(all, receiptId);
  return ex ? `${ex.number} already covers this receipt; edit that one.` : undefined;
}

/** One sentence when the landed cost cannot be edited. */
export const editRefusal = (lc: LandedCost): string | undefined =>
  lc.status === "posted" ? `${lc.number} is posted and cannot be edited.` : undefined;

/** Post a draft landed cost. */
export function postLandedCostRecord(lc: LandedCost, all: readonly LandedCost[], ctx: Ctx): Result<Pick<LandedCost, "status" | "history">> {
  if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can post a landed cost." };
  const refusal = editRefusal(lc);
  if (refusal) return { ok: false, error: refusal };
  const other = all.find((x) => x.receiptId === lc.receiptId && x.id !== lc.id);
  if (other) return { ok: false, error: `${other.number} already covers this receipt.` };
  if (lc.charges.length === 0) return { ok: false, error: "Add at least one charge before posting." };
  return {
    ok: true,
    patch: { status: "posted", history: [...lc.history, historyEntry(ctx, `${ctx.user.name} posted the landed cost.`)] },
  };
}
