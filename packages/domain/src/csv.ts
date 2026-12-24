/** One line of an import dry run, shared by every import. */
export interface PlanLine {
  line: number;
  code: string;
  action: "create" | "update" | "unchanged" | "error";
  text: string;
}

export interface CsvRow {
  /** The file line where the row starts; the first line of the file is 1. */
  line: number;
  /** One per heading. */
  cells: string[];
  /** Why this line cannot be used. */
  problem?: string;
}

export interface CsvTable {
  headings: string[];
  rows: CsvRow[];
}

/** Reads a comma-separated UTF-8 file, such as one written by `toCsv`, or says why it cannot be read. */
export function readCsv(text: string): CsvTable | { error: string } {
  // U+FFFD is what the browser puts in place of bytes that are not UTF-8.
  if (text.includes("\uFFFD")) return { error: "Save the file as CSV UTF-8 and try again." };
  const source = text.replace(/^\uFEFF/, "");
  if (source.trim() === "") return { error: "This file is empty." };

  const records: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endCell = () => {
    // Take off the apostrophe that `toCsv` puts before text that starts like a formula.
    cells.push(cell.replace(/^'(?=[=+\-@\t\r])/, ""));
    cell = "";
  };
  const endRecord = () => {
    endCell();
    if (cells.some((c) => c.trim() !== "")) records.push({ line: start, cells });
    cells = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const lineEnd = ch === "\n" || (ch === "\r" && source[i + 1] !== "\n");
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
      if (lineEnd) line += 1;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") endCell();
    else if (lineEnd) {
      endRecord();
      line += 1;
      start = line;
    } else if (ch !== "\r") cell += ch;
  }
  if (quoted) return { error: `A quote opened on line ${start} or later is never closed.` };
  endRecord();

  const [head, ...rows] = records;
  if (!head) return { error: "This file is empty." };
  const headings = head.cells.map((h) => h.trim());
  // Spreadsheets often leave empty columns at the end.
  while (headings.at(-1) === "") headings.pop();
  if (headings.length === 1 && headings[0].includes(";")) {
    return { error: "This file is separated by semicolons. Save it as a comma-separated CSV and try again." };
  }
  const lower = headings.map((h) => h.toLowerCase());
  const repeated = headings.find((h, i) => h !== "" && lower.indexOf(lower[i]) !== i);
  if (repeated !== undefined) return { error: `The heading "${repeated}" appears more than once.` };
  if (rows.length === 0) return { error: "This file has headings but no rows." };

  return {
    headings,
    rows: rows.map((r) => {
      const row: CsvRow = { line: r.line, cells: headings.map((_, i) => r.cells[i] ?? "") };
      if (r.cells.slice(headings.length).some((c) => c.trim() !== "")) {
        row.problem = `Line ${r.line} has more cells than there are headings.`;
      }
      return row;
    }),
  };
}
