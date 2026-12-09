export type CsvCell = string | number;

const escape = (v: CsvCell): string => {
  // Text that starts like a formula would run in a spreadsheet; a leading apostrophe makes it plain text. Numbers stay as they are.
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) || s !== s.trim() ?`"${s.replace(/"/g, '""')}"` : s;
};

/** CSV text with CRLF line endings; numbers are written plain, with no thousands separators; text that could run as a spreadsheet formula gets a leading apostrophe. */
export function toCsv(head: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return [head, ...rows].map((r) => r.map(escape).join(",")).join("\r\n");
}

/** Saves text as a file through the browser. */
export function downloadCsv(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
