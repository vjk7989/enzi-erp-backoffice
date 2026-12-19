import { z } from "zod";

import { ACCOUNT_SUBTYPES, normalSide, STARTER_CHART, type AccountSubType, type AccountType, type ChartAccount } from "./books";
import type { Journal } from "./journal";
import { formatMinor } from "./money";

const TYPES = Object.keys(ACCOUNT_SUBTYPES) as AccountType[];
const FIRST_DIGITS: Record<AccountType, string> = { asset: "1", liability: "2", equity: "3", income: "4", expense: "5678" };
const digitOk = (code: string, type: AccountType) => FIRST_DIGITS[type].includes(code[0] ?? "-");
const subTypeOk = (type: AccountType, subType: string) => (ACCOUNT_SUBTYPES[type] as readonly string[]).includes(subType);

export const AccountSchema = z
  .object({
    id: z.string().min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    code: z.string().regex(/^\d{4}$/, "The code is four digits."),
    name: z.string().trim().min(1).max(60),
    type: z.enum(["asset", "liability", "equity", "income", "expense"]),
    subType: z.string(),
    parentId: z.string().min(1).optional(),
    status: z.enum(["active", "retired"]),
  })
  .superRefine((r, ctx) => {
    if (/^\d{4}$/.test(r.code) && !digitOk(r.code, r.type))
      ctx.addIssue({ code: "custom", path: ["code"], message: "The first digit of the code must match the type." });
    if (!subTypeOk(r.type, r.subType))
      ctx.addIssue({ code: "custom", path: ["subType"], message: "The sub-type must belong to the type." });
  });
export type Account = z.infer<typeof AccountSchema>;

const STARTER = new Map(STARTER_CHART.map((c) => [c.code, c]));

/** True for the 37 starter accounts: their code, type and sub-type are locked and they are never retired. */
export const isSystem = (code: string): boolean => STARTER.has(code);

/**
 * The live chart: the system accounts (code, type, sub-type from the starter chart; name and heading from
 * a saved record when there is one) plus the founder accounts, sorted by code.
 */
export function chartFrom(records: readonly Account[]): ChartAccount[] {
  const codeById = new Map(records.map((r) => [r.id, r.code]));
  const parentOf = (r: Account | undefined) => (r?.parentId ? codeById.get(r.parentId) : undefined);
  const entry = (
    code: string,
    name: string,
    type: AccountType,
    subType: AccountSubType,
    status: "active" | "retired",
    parentCode: string | undefined,
  ): ChartAccount =>
    Object.freeze({
      code,
      name,
      type,
      subType,
      normal: normalSide(type, subType),
      status,
      ...(parentCode ? { parentCode } : {}),
    });
  const system = STARTER_CHART.map((c) => {
    const r = records.find((x) => x.code === c.code);
    return entry(c.code, r?.name ?? c.name, c.type, c.subType, "active", parentOf(r));
  });
  const founder = records
    .filter((r) => !isSystem(r.code))
    .map((r) => entry(r.code, r.name, r.type, r.subType as AccountSubType, r.status, parentOf(r)));
  return [...system, ...founder].sort((x, y) => (x.code < y.code ? -1 : x.code > y.code ? 1 : 0));
}

const label = (r: { code: string; name: string }) => `${r.code} ${r.name}`;

/**
 * One sentence when saving `next` (new when `before` is undefined) would break a chart rule, else null.
 * `records` are the saved accounts; `posted` the codes any journal line uses.
 */
export function accountProblem(
  next: Account,
  before: Account | undefined,
  records: readonly Account[],
  posted: ReadonlySet<string>,
): string | null {
  const others = records.filter((r) => r.id !== next.id);
  if (!/^\d{4}$/.test(next.code)) return "The code is four digits.";
  if (!TYPES.includes(next.type)) return `${next.type} is not an account type.`;
  if (!digitOk(next.code, next.type))
    return `The code of ${next.type} accounts starts with ${FIRST_DIGITS[next.type].split("").join(", ").replace(/, (\d)$/, " or $1")}.`;
  if (!subTypeOk(next.type, next.subType)) return `${next.subType} is not a ${next.type} sub-type.`;
  if (others.some((r) => r.code === next.code) || (isSystem(next.code) && before?.code !== next.code))
    return `Code ${next.code} is already in the chart.`;

  const isSys = before !== undefined && isSystem(before.code);
  const changed = before !== undefined && (before.code !== next.code || before.type !== next.type || before.subType !== next.subType);
  if (isSys && changed) return `${label(before)} is a system account; its code, type and sub-type cannot change.`;
  if (before && changed && posted.has(before.code))
    return `${label(before)} already has postings; its code, type and sub-type cannot change.`;

  const children = others.filter((r) => r.parentId === next.id);
  if (children.length > 0) {
    if (isSys) return `${label(next)} is a system account and cannot be a heading.`;
    if (next.parentId) return `${label(next)} has accounts under it, so it cannot go under a heading.`;
    if (posted.has(before?.code ?? next.code)) return `${label(next)} has postings, so it cannot be a heading.`;
    const odd = children.find((c) => c.type !== next.type || c.subType !== next.subType);
    if (odd) return `${label(odd)} must keep the type and sub-type of its heading ${label(next)}.`;
  }
  if (next.parentId) {
    const parent = others.find((r) => r.id === next.parentId);
    if (!parent) return "The heading is not in the chart.";
    if (isSystem(parent.code)) return `${label(parent)} is a system account and cannot be a heading.`;
    if (parent.parentId) return `${label(parent)} is under a heading, so it cannot be a heading itself.`;
    if (posted.has(parent.code)) return `${label(parent)} has postings, so it cannot be a heading.`;
    if (parent.type !== next.type || parent.subType !== next.subType)
      return `Under ${label(parent)} the account must be ${parent.type}, ${parent.subType}.`;
    if (next.status === "active" && parent.status === "retired") return `${label(parent)} is retired; bring it back first.`;
  }
  return null;
}

/** An amount for people: SGD as S$, anything else (INR, or none given) as rupees, with local grouping. */
export function amountText(units: number, currency: string | undefined): string {
  const ccy = currency ?? "INR";
  const [whole = "0", frac = "00"] = formatMinor(units, ccy).split(".");
  const [sign, locale] = ccy === "SGD" ? ["S$", "en-SG"] : ["\u20b9", "en-IN"];
  return `${sign}${Number(whole).toLocaleString(locale)}.${frac}`;
}

/** One sentence when the account may not be retired, else null. `closing` is in whole minor units. */
export function retireBlocker(
  account: Account,
  records: readonly Account[],
  balances: readonly { companyId: string; closing: number; companyName?: string; currency?: string }[],
): string | null {
  if (isSystem(account.code)) return `${label(account)} is a system account and cannot be retired.`;
  if (records.some((r) => r.parentId === account.id && r.status === "active"))
    return `${label(account)} still has active accounts under it. Retire them first.`;
  const open = balances.find((b) => b.closing !== 0);
  if (open)
    return `${label(account)} still has a balance of ${amountText(Math.abs(open.closing), open.currency)} in ${open.companyName ?? open.companyId}. Move it first.`;
  return null;
}

/** Every account code used on any journal line. */
export function postedCodes(journals: readonly Pick<Journal, "lines">[]): Set<string> {
  return new Set(journals.flatMap((j) => j.lines.map((l) => l.account)));
}
