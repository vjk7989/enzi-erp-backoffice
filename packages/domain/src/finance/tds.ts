import { z } from "zod";

import { financialYear } from "../sales/invoice";

export const TDS_SECTION_CODES = ["194C", "194J-technical", "194J-professional", "194Q"] as const;
export type TdsSectionCode = (typeof TDS_SECTION_CODES)[number];

type Section = {
  label: string;
  pct: number;
  noPanPct: number;
  /** Nothing is deducted up to this much in a financial year. */
  yearly: number;
  /** One document over this is taxed by itself. */
  single?: number;
  /** Rate when the PAN's 4th letter is P (person) or H (HUF). */
  individualPct?: number;
  /** Only the part over the yearly threshold is taxed; no catch-up on earlier documents. */
  excessOnly?: boolean;
};

/** Demo defaults, ENZI to confirm. */
export const TDS_SECTIONS: Record<TdsSectionCode, Section> = {
  "194C": { label: "194C Job work and contracts", pct: 2, individualPct: 1, noPanPct: 20, single: 30_000, yearly: 100_000 },
  "194J-technical": { label: "194J Technical services", pct: 2, noPanPct: 20, yearly: 50_000 },
  "194J-professional": { label: "194J Professional fees", pct: 10, noPanPct: 20, yearly: 50_000 },
  "194Q": { label: "194Q Purchase of goods", pct: 0.1, noPanPct: 5, yearly: 5_000_000, excessOnly: true },
};

/** Frozen on the invoice or jobber bill at approval. */
export const TdsSchema = z.object({
  section: z.enum(TDS_SECTION_CODES),
  pct: z.number(),
  base: z.number(),
  taxedBase: z.number(),
  amount: z.number().int(),
  /** Ids of earlier undeducted documents taken into this one's taxed base. */
  caughtUp: z.array(z.string()),
  deductedOn: z.iso.date(),
  note: z.string(),
});
export type Tds = z.infer<typeof TdsSchema>;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** The India test for suppliers, shared with the supplier form and detail: a typed country may differ in case or spacing. */
export const isIndia = (country: string) => country.trim().toLowerCase() === "india";

/** TDS on one document, or undefined when none applies. `doc.base` and `earlier` bases exclude GST. */
export function tdsFor({
  supplier,
  companyId,
  doc,
  earlier,
  today,
}: {
  supplier: { name: string; country: string; pan?: string; tdsSection?: TdsSectionCode };
  companyId: string;
  doc: { id: string; date: string; base: number };
  earlier: { id: string; date: string; base: number; tds?: Tds }[];
  today: string;
}): Tds | undefined {
  const { name, country, pan, tdsSection: section } = supplier;
  if (companyId !== "co-in" || !isIndia(country) || !section) return undefined;

  const rule = TDS_SECTIONS[section];
  const code = section.split("-")[0];
  const { base } = doc;
  const year = earlier.filter((e) => financialYear(e.date) === financialYear(doc.date));
  const fy = year.reduce((sum, e) => sum + e.base, base);
  const pct = !pan ? rule.noPanPct : "PH".includes(pan[3]) ? (rule.individualPct ?? rule.pct) : rule.pct;

  let taxedBase = 0;
  let caughtUp: string[] = [];
  let note: string;
  if (rule.excessOnly) {
    taxedBase = Math.min(base, Math.max(0, fy - rule.yearly));
    note = taxedBase
      ? `${code} at ${pct} %: ${name} has ${rupees(fy)} this year; the ${rupees(taxedBase)} over ${rupees(rule.yearly)} is taxed.`
      : `${code}: ${rupees(fy)} bought from ${name} this year, under ${rupees(rule.yearly)}; nothing deducted.`;
  } else {
    const overYear = fy > rule.yearly;
    const overSingle = rule.single !== undefined && base > rule.single;
    if (overYear) {
      const taken = new Set(year.flatMap((e) => e.tds?.caughtUp ?? []));
      const missed = year.filter((e) => !e.tds?.amount && !taken.has(e.id));
      taxedBase = missed.reduce((sum, e) => sum + e.base, base);
      caughtUp = missed.map((e) => e.id);
    } else if (overSingle) {
      taxedBase = base;
    }
    // A bill that is large enough by itself says so, unless it also takes earlier bills in.
    if (overSingle && !caughtUp.length) {
      note = `${code} at ${pct} %: ${rupees(base)} is over ${rupees(rule.single!)} in one bill.`;
    } else if (overYear) {
      const more = caughtUp.length ? `; ${caughtUp.length} earlier ${caughtUp.length === 1 ? "bill" : "bills"} taken in` : "";
      note = `${code} at ${pct} %: ${name} has ${rupees(fy)} this year, over ${rupees(rule.yearly)}${more}.`;
    } else {
      note = rule.single
        ? `${code}: ${rupees(base)} in one bill and ${rupees(fy)} this year are under ${rupees(rule.single)} and ${rupees(rule.yearly)}; nothing deducted.`
        : `${code}: ${rupees(fy)} this year is under ${rupees(rule.yearly)}; nothing deducted.`;
    }
  }
  // A catch-up can ask for more than this document holds; the rest is not deducted.
  const wanted = Math.round((taxedBase * pct) / 100);
  const amount = Math.min(wanted, Math.floor(base));
  if (!pan && amount > 0) note = `No PAN for ${name}, so ${code} is deducted at ${pct} %. ${note}`;
  if (amount < wanted) note += ` Capped at this bill's value; ${rupees(wanted - amount)} not deducted.`;
  return { section, pct, base, taxedBase, amount, caughtUp, deductedOn: today, note };
}

/** Indian TDS quarter of a YYYY-MM-DD date: Q1 is April to June. */
export function quarterOf(date: string): { fy: string; q: number; label: string } {
  const month = Number(date.slice(5, 7));
  const fy = financialYear(date);
  const q = Math.floor(((month + 8) % 12) / 3) + 1;
  const months = ["Apr–Jun", "Jul–Sep", "Oct–Dec", "Jan–Mar"][q - 1];
  return { fy, q, label: `Q${q} 20${fy.slice(0, 2)}-${fy.slice(2)} (${months})` };
}

/** The 7th of the next month; March deductions are due on 30 April. */
export function depositDue(date: string): string {
  const [y, m] = date.split("-").map(Number);
  if (m === 3) return `${y}-04-30`;
  return m === 12 ? `${y + 1}-01-07` : `${y}-${String(m + 1).padStart(2, "0")}-07`;
}
