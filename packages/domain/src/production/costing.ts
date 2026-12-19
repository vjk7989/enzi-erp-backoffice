import type { FxRate, Material } from "../masters";
import { agreedRate, type PriceListEntry } from "../procurement/price-list";
import { latestRateToInr, round2 } from "../procurement/purchase-order";
import { rateFor, type RateRule } from "../product/hsn";
import type { Style } from "../product/style";
import { explodeBomRaw, type BomLine } from "./bom";
import type { TechPack } from "./tech-pack";

export type CostLine = {
  materialId: string;
  name: string;
  qty: number;
  uom: string;
  /** Rupees per unit; null when no rate could be worked out. */
  rate: number | null;
  rateSource: "agreed" | "latest" | "none";
  currency: string;
  /** Rupees; null when the line is left out of the total. */
  amount: number | null;
};

export type CostSheet = {
  lines: CostLine[];
  totals: {
    materials: number;
    cmt: number;
    perGarment: number;
    gapToTarget: number | null;
    gapToStyleCost: number | null;
    pctOfMrp: number | null;
  };
  flags: string[];
};

type Input = {
  techPack: Pick<TechPack, "bom" | "cmtRate" | "currency" | "targetCost">;
  materials: readonly Material[];
  priceLists: readonly PriceListEntry[];
  fxRates: readonly FxRate[];
  style: Pick<Style, "cost" | "mrp">;
  date: string;
  /** Cost this colour's BOM; without it only lines for every colour are costed. */
  colourCode?: string;
};

/** True when any line, at any level, applies to one colour only. */
function hasColouredLine(bom: readonly BomLine[], materials: readonly Material[], seen: readonly string[] = []): boolean {
  return bom.some((l) => {
    if (l.colourCode !== undefined) return true;
    const m = materials.find((x) => x.id === l.materialId);
    return m?.kind === "semi-finished" && !!m.bom && !seen.includes(m.id) && hasColouredLine(m.bom, materials, [...seen, m.id]);
  });
}

/** A style's cost per garment from its tech pack, worked out on the spot and never stored. */
export function costSheet({ techPack, materials, priceLists, fxRates, style, date, colourCode }: Input): CostSheet {
  const flags: string[] = [];
  const exploded = explodeBomRaw(techPack.bom, colourCode, materials);
  if (exploded.problem) flags.push(exploded.problem);
  if (!colourCode && hasColouredLine(techPack.bom, materials)) flags.push("Some lines are colour-specific; pick a colour");
  const lines = exploded.lines.map((b): CostLine => {
    const m = materials.find((x) => x.id === b.materialId);
    const name = m?.name ?? b.materialId;
    const base = { materialId: b.materialId, name, qty: b.qty, uom: b.uom };
    const entry =
      (m?.preferredSupplierId ? agreedRate(priceLists, m.preferredSupplierId, b.materialId, date) : null) ?? null;
    const source: CostLine["rateSource"] = entry ? "agreed" : "latest";
    const chosen =
      entry ??
      priceLists
        .filter((p) => p.materialId === b.materialId && p.validFrom <= date)
        .sort((a, c) => c.validFrom.localeCompare(a.validFrom) || c.id.localeCompare(a.id))[0];
    if (!chosen) {
      flags.push(`No rate for ${name}`);
      return { ...base, rate: null, rateSource: "none", currency: "INR", amount: null };
    }
    const fx = latestRateToInr(fxRates, chosen.currency);
    if (fx === undefined) {
      flags.push(`No FX for ${chosen.currency} (${name})`);
      return { ...base, rate: null, rateSource: source, currency: chosen.currency, amount: null };
    }
    const rate = round2(chosen.rate * fx);
    return { ...base, rate, rateSource: source, currency: chosen.currency, amount: round2(rate * b.qty) };
  });

  const materialsTotal = round2(lines.reduce((s, l) => s + (l.amount ?? 0), 0));
  const cmtFx = latestRateToInr(fxRates, techPack.currency);
  if (cmtFx === undefined) flags.push(`No FX for ${techPack.currency} (cut-make-trim)`);
  const cmt = cmtFx === undefined ? 0 : round2(techPack.cmtRate * cmtFx);
  const perGarment = round2(materialsTotal + cmt);
  return {
    lines,
    totals: {
      materials: materialsTotal,
      cmt,
      perGarment,
      gapToTarget: techPack.targetCost === undefined ? null : round2(perGarment - techPack.targetCost),
      gapToStyleCost: style.cost > 0 ? round2(perGarment - style.cost) : null,
      pctOfMrp: style.mrp > 0 ? Math.round((perGarment / style.mrp) * 1000) / 10 : null,
    },
    flags,
  };
}

export const PRICE_DEFAULTS = { jobWork: 0, overheadPct: 10, landedPct: 0, marginPct: 75 };

export type MrpSuggestion = {
  fullCost: number;
  mrp: number;
  gstPct: number;
  gstInMrp: number;
  netAtMrp: number;
  marginPct: number;
  /** Null when the style has no MRP. */
  currentMarginPct: number | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const inRange = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max;

/** The next price ending in 99 at or above a tax-inclusive price, worked in paise. */
const priceEnding99 = (price: number) => Math.ceil((Math.round(price * 100) + 100) / 10_000) * 100 - 1;

/** A suggested MRP from the cost per garment. A suggestion only; it never changes the style. */
export function suggestMrp(input: {
  perGarment: number;
  jobWork: number;
  overheadPct: number;
  landedPct: number;
  marginPct: number;
  rule: RateRule;
  styleMrp: number;
}): MrpSuggestion | { problem: string } {
  const { perGarment, jobWork, overheadPct, landedPct, marginPct, rule, styleMrp } = input;
  if (!inRange(overheadPct, 100)) return { problem: "Enter overhead as a percent, 0 to 100." };
  if (!inRange(landedPct, 100)) return { problem: "Enter landed cost as a percent, 0 to 100." };
  if (!inRange(marginPct, 99)) return { problem: "Enter a margin of 0 to 99 percent." };
  if (!inRange(jobWork, Infinity)) return { problem: "Enter job work in rupees, zero or more." };

  const base = round2(perGarment + jobWork);
  const fullCost = round2(base + round2((base * overheadPct) / 100) + round2((base * landedPct) / 100));
  const net = round2(fullCost / (1 - marginPct / 100));
  const mrpAt = (r: number) => priceEnding99(round2(net * (1 + r / 100)));

  let gstPct = rule.kind === "flat" ? rule.rate : rule.low;
  let mrp = mrpAt(gstPct);
  if (rule.kind === "band" && rateFor(rule, mrp) !== gstPct) {
    gstPct = rule.high;
    mrp = mrpAt(gstPct);
  }
  const marginOn = (price: number, r: number) => {
    const n = round2(price / (1 + r / 100));
    return { net: n, margin: round1(((n - fullCost) / n) * 100) };
  };
  const at = marginOn(mrp, gstPct);
  return {
    fullCost,
    mrp,
    gstPct,
    gstInMrp: round2(mrp - at.net),
    netAtMrp: at.net,
    marginPct: at.margin,
    currentMarginPct: styleMrp > 0 ? marginOn(styleMrp, rateFor(rule, styleMrp)).margin : null,
  };
}
