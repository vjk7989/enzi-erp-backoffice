import { parseSkuId, type Style } from "../product/style";
import type { Conversion } from "../stock/conversion";
import type { NewJournal } from "./journal";
import { allocateUnits, toMinor } from "./money";
import { buildDraft, dayOf } from "./post-stock";
import { cogs, type CostEvent } from "./valuation";

const COMPANY = "co-in";

/** A cost event that remembers which conversion made it, so that conversion and earlier ones never cost their input from it. */
export type ConversionCostEvent = CostEvent & { conversion: { at: string; number: string } };

type Order = { at: string; number: string };
const inOrder = (a: Order, b: Order) => a.at.localeCompare(b.at) || a.number.localeCompare(b.number);

const memoOf = (c: Conversion) => `Conversion ${c.number}`;

/** The input at its average on the day, and the input plus the extra cost, in paise. */
function valueOf(c: Conversion, events: readonly CostEvent[], styles: readonly Style[]) {
  const r = cogs(events, c.from.skuId, c.from.qty, COMPANY, dayOf(c.at), styles);
  if (!r.ok) return r.error;
  const input = r.patch.valueMinor;
  const extra = toMinor(c.extraCost, "INR");
  return { input, extra, total: input + extra };
}

/** The MRP in paise of a SKU's style; undefined when the style is unknown. */
function mrpOf(skuId: string, styles: readonly Style[]) {
  const code = parseSkuId(skuId)?.styleCode;
  const style = styles.find((s) => s.code.toLowerCase() === code);
  return style && toMinor(style.mrp, "INR");
}

/**
 * One transfer-in per output, sharing the input value plus the extra cost by MRP × qty, exact to the paisa.
 * Conversions are taken in `at` order, so a chain uses the new average. One with no input cost or an output of unknown
 * style is left out; `postConversion` refuses it and says what is missing.
 */
export function conversionCostEvents(
  conversions: readonly Conversion[],
  baseEvents: readonly CostEvent[],
  styles: readonly Style[],
): ConversionCostEvent[] {
  const out: ConversionCostEvent[] = [];
  // after receipts and customs transfers (from 0), before landed costs (from 300,000) of the same day
  let seq = 200_000;
  for (const c of [...conversions].sort(inOrder)) {
    const v = valueOf(c, [...baseEvents, ...out], styles);
    const weights = c.outputs.map((o) => (mrpOf(o.skuId, styles) ?? 0) * o.qty);
    if (typeof v === "string" || weights.includes(0)) continue;
    const shares = allocateUnits(weights, v.total);
    c.outputs.forEach((o, i) =>
      out.push({
        kind: "transferIn",
        companyId: COMPANY,
        skuId: o.skuId,
        date: dayOf(c.at),
        seq: seq++,
        qty: o.qty,
        valueMinor: shares[i]!,
        conversion: { at: c.at, number: c.number },
      }),
    );
  }
  return out;
}

/** Dr 1300 (input value + extra) / Cr 1300 (input value) / Cr 1330 (extra cost), or a refusal sentence. */
export function postConversion(c: Conversion, events: readonly CostEvent[], styles: readonly Style[]): NewJournal | string {
  // this conversion's own outputs and later ones must not change what its input was worth
  const before = events.filter((e) => !("conversion" in e) || inOrder((e as ConversionCostEvent).conversion, c) < 0);
  const v = valueOf(c, before, styles);
  if (typeof v === "string") return `${memoOf(c)}: ${v}`;
  const unpriced = c.outputs.find((o) => !mrpOf(o.skuId, styles));
  if (unpriced) return `${memoOf(c)}: No MRP for ${unpriced.skuId}`;
  return buildDraft(
    COMPANY,
    dayOf(c.at),
    { type: "stock-conversion", id: c.id },
    memoOf(c),
    [["1300", v.total]],
    [["1300", v.input], ["1330", v.extra]],
  );
}
