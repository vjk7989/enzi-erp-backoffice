import { z } from "zod";

import { readCsv } from "../csv";
import { formatMinor } from "./money";

const column = z.string().trim().min(1, "Name the column.");

/** Which heading of a bank's CSV holds what (E23 R3). Columns are named by their heading text. */
export const StatementMappingSchema = z
  .object({
    /** The file line that holds the headings; anything above it is the bank's preamble. */
    headerLine: z.number().int().min(1).default(1),
    date: column,
    dateFormat: z.enum(["DD/MM/YYYY", "YYYY-MM-DD", "DD-MMM-YYYY"]),
    description: column,
    reference: column.optional(),
    /** One signed column (+ in, - out), or else `debit` and `credit`. */
    amount: column.optional(),
    debit: column.optional(),
    credit: column.optional(),
  })
  .refine((m) => (m.amount ? !m.debit && !m.credit : Boolean(m.debit && m.credit)), "Choose one amount column, or a debit and a credit column.");
export type StatementMapping = z.infer<typeof StatementMappingSchema>;

export const DEFAULT_MAPPING: StatementMapping = {
  headerLine: 1,
  date: "Date",
  dateFormat: "DD/MM/YYYY",
  description: "Description",
  reference: "Reference",
  amount: "Amount",
};

export interface StatementLine {
  /** The line in the file. */
  line: number;
  date: string;
  description: string;
  reference?: string;
  /** Signed whole minor units: + money in, - money out. */
  amountMinor: number;
}

const MAX_ROWS = 500;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// Plain, Indian (1,23,456) or thousands (123,456) grouping, with at most 2 decimals.
const AMOUNT = /^-?(\d+|\d{1,3}(,\d{2})*,\d{3}|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/;

/** The ISO date, or undefined when the text is not a real date in that format. */
function isoDate(text: string, format: StatementMapping["dateFormat"]): string | undefined {
  let iso = text;
  if (format === "DD/MM/YYYY") {
    const [, d, m, y] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) ?? [];
    iso = y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : "";
  } else if (format === "DD-MMM-YYYY") {
    const [, d, mmm = "", y] = /^(\d{1,2})-([a-z]{3})-(\d{4})$/i.exec(text) ?? [];
    const month = MONTHS.indexOf(mmm.toLowerCase()) + 1;
    iso = month ? `${y}-${String(month).padStart(2, "0")}-${d.padStart(2, "0")}` : "";
  }
  return z.iso.date().safeParse(iso).success ? iso : undefined;
}

/** Read from the text itself, so no floating point is involved. */
function minorUnits(text: string): number | undefined {
  if (!AMOUNT.test(text)) return undefined;
  const [whole, decimals = ""] = text.replace(/[-,]/g, "").split(".");
  const units = Number(whole + decimals.padEnd(2, "0"));
  if (!Number.isSafeInteger(units)) return undefined;
  return text.startsWith("-") && units !== 0 ? -units : units;
}

/** The statement's lines, or a sentence saying why the whole file is refused. */
export function parseStatement(text: string, mapping: StatementMapping): { lines: StatementLine[] } | { error: string } {
  // Blank the preamble but keep its line breaks, so that line numbers stay those of the file.
  const parts = text.split(/(\r\n|\r|\n)/);
  const table = readCsv(parts.map((p, i) => (i % 2 === 0 && i / 2 < mapping.headerLine - 1 ? "" : p)).join(""));
  if ("error" in table) return table;

  const headings = table.headings.map((h) => h.toLowerCase());
  const { date, description, reference, amount, debit, credit } = mapping;
  const missing = [date, description, reference, amount, debit, credit].find((name) => name !== undefined && !headings.includes(name.toLowerCase()));
  if (missing !== undefined) return { error: `The heading line (line ${mapping.headerLine}) has no "${missing}" column.` };
  const over = table.rows[MAX_ROWS];
  if (over) return { error: `Line ${over.line} is row ${MAX_ROWS + 1}. Import at most ${MAX_ROWS} rows at a time.` };

  const lines: StatementLine[] = [];
  for (const row of table.rows) {
    if (row.problem) return { error: row.problem };
    const cell = (name: string | undefined) => (name === undefined ? "" : row.cells[headings.indexOf(name.toLowerCase())].trim());
    const refuse = (why: string) => ({ error: `Line ${row.line}: ${why}` });

    const iso = isoDate(cell(date), mapping.dateFormat);
    if (!iso) return refuse(`"${cell(date)}" is not a date in the format ${mapping.dateFormat}.`);

    let raw = cell(amount);
    let out = false;
    if (amount === undefined) {
      // Banks fill the unused column with a zero or a dash.
      const side = (name: string | undefined) => (cell(name) === "-" || minorUnits(cell(name)) === 0 ? "" : cell(name));
      const paid = side(debit);
      const received = side(credit);
      if (paid && received) return refuse("both debit and credit are filled.");
      if (!paid && !received) return refuse("neither debit nor credit is filled.");
      out = paid !== "";
      raw = paid || received;
      if (raw.startsWith("-")) return refuse("debit and credit amounts cannot be negative.");
    }
    if (!raw) return refuse("the amount is empty.");
    const units = minorUnits(raw);
    if (units === undefined) return refuse(`"${raw}" is not an amount.`);
    if (units === 0) return refuse("the amount is zero.");

    const ref = cell(reference);
    lines.push({ line: row.line, date: iso, description: cell(description), ...(ref && { reference: ref }), amountMinor: out ? -units : units });
  }
  return { lines };
}

type Identity = Pick<StatementLine, "date" | "amountMinor" | "description" | "reference">;
const identity = (l: Identity) => JSON.stringify([l.date, l.amountMinor, l.description, l.reference ?? ""]);

/** Drops the lines already imported: with n copies in the file and m stored, n - m are added. */
export function newLines(parsed: readonly StatementLine[], stored: readonly Identity[]): { add: StatementLine[]; alreadyImported: number } {
  const held = new Map<string, number>();
  for (const l of stored) held.set(identity(l), (held.get(identity(l)) ?? 0) + 1);
  const add = parsed.filter((l) => {
    const m = held.get(identity(l)) ?? 0;
    if (m > 0) held.set(identity(l), m - 1);
    return m === 0;
  });
  return { add, alreadyImported: parsed.length - add.length };
}

/** Why the new lines cannot be imported into this account; any sentence refuses the whole file. */
export function importProblems(lines: readonly StatementLine[], { startOn, today, reconciledTo }: { startOn: string; today: string; reconciledTo?: string }): string[] {
  return lines.flatMap(({ line, date }) => {
    if (date < startOn) return [`Line ${line}: ${date} is before the account's start date, ${startOn}.`];
    if (date > today) return [`Line ${line}: ${date} is after today.`];
    if (reconciledTo && date <= reconciledTo) return [`Line ${line}: ${date} is on or before the last reconciled date, ${reconciledTo}.`];
    return [];
  });
}

interface DemoEntry {
  date: string;
  amountMinor: number;
  text: string;
  /** Entries with the same group and date reach the bank as one line, such as a day's settlement payout. */
  group?: string;
}

/** A sample statement in `DEFAULT_MAPPING` made from the account's entries. */
export function demoStatementCsv(entries: readonly DemoEntry[]): string {
  const grouped = new Map<string, DemoEntry>();
  entries.forEach((e, i) => {
    const key = e.group === undefined ? String(i) : JSON.stringify([e.group, e.date]);
    const held = grouped.get(key);
    grouped.set(key, held ? { ...held, amountMinor: held.amountMinor + e.amountMinor } : e);
  });
  const lines = [...grouped.values()].filter((e) => e.amountMinor !== 0).sort((a, b) => a.date.localeCompare(b.date));
  // The newest entry has not reached the bank yet.
  const newest = lines.pop();
  const last = lines.at(-1) ?? newest;
  if (last) lines.push({ date: last.date, amountMinor: -25000, text: "BANK CHARGES" });

  const rows = lines.map((e) => {
    const [y, m, d] = e.date.split("-");
    return `${d}/${m}/${y},"${e.text.replaceAll('"', '""')}",,${formatMinor(e.amountMinor, "INR")}`;
  });
  return ["Date,Description,Reference,Amount", ...rows, ""].join("\r\n");
}
