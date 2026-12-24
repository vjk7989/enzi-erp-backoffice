"use client";

import { readCsv, type CsvTable, type PlanLine } from "@enzi/domain/csv";
import { Button, DataTable, FactCell, FactRow, Field, Input, StatusPill, toast, type StatusTone } from "@enzi/ui";
import { useMemo, useRef, useState, type ChangeEvent, type ComponentProps } from "react";

type CsvImportProps = {
  /** The dry run: what the file would do, or one sentence why it cannot be used. */
  check: (table: CsvTable) => Promise<{ lines: PlanLine[] } | { error: string }>;
  /** Saves all of the file or none of it; `lines` is the fresh check of a refusal. */
  apply: (table: CsvTable) => Promise<{ ok: true; created: number; updated: number } | { ok: false; error: string; lines?: PlanLine[] }>;
  onApplied: () => void | Promise<void>;
};

const ACTIONS: Record<PlanLine["action"], { label: string; tone: StatusTone }> = {
  create: { label: "New", tone: "green" },
  update: { label: "Changed", tone: "blue" },
  unchanged: { label: "No change", tone: "neutral" },
  error: { label: "To fix", tone: "red" },
};

const columns: ComponentProps<typeof DataTable<PlanLine>>["columns"] = [
  { accessorKey: "line", header: "Line" },
  { accessorKey: "code", header: "Code" },
  {
    id: "action",
    header: "Result",
    accessorFn: (l) => ACTIONS[l.action].label,
    cell: ({ row: { original: l } }) => <StatusPill tone={ACTIONS[l.action].tone}>{ACTIONS[l.action].label}</StatusPill>,
  },
  { accessorKey: "text", header: "What happens" },
];

type Result = { table?: CsvTable; lines?: PlanLine[]; error?: string; refused?: boolean };

/** Choose a CSV file, see every line, then apply all of it or none. */
export function CsvImport({ check, apply, onApplied }: CsvImportProps) {
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<Result>({});
  const [applying, setApplying] = useState(false);
  /** The newest file chosen, so a slower check of an earlier one is dropped. */
  const latest = useRef(0);
  const busy = useRef(false);

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Cleared so that the same file can be chosen again after a fix.
    e.target.value = "";
    if (!file) return;
    const mine = ++latest.current;
    setFileName(file.name);
    setResult({});
    let next: Result;
    try {
      const table = readCsv(await file.text());
      if ("error" in table) next = table;
      else {
        const plan = await check(table);
        next = "error" in plan ? plan : { table, lines: plan.lines };
      }
    } catch {
      next = { error: "We could not check this file. Try again." };
    }
    if (mine === latest.current) setResult(next);
  };

  const lines = result.lines;
  // Bad lines first; memoised so that the table keeps its page.
  const rows = useMemo(() => [...(lines ?? [])].sort((a, b) => Number(b.action === "error") - Number(a.action === "error")), [lines]);
  const count = (action: PlanLine["action"]) => rows.filter((l) => l.action === action).length;
  const changes = count("create") + count("update");

  const submit = async () => {
    if (busy.current || !result.table) return;
    busy.current = true;
    setApplying(true);
    try {
      const done = await apply(result.table);
      if (done.ok) {
        toast(`${done.created} added, ${done.updated} changed.`);
        // Stays busy: the page is leaving.
        await onApplied();
        return;
      }
      setResult({ ...result, lines: done.lines ?? result.lines, error: done.error, refused: true });
    } catch {
      setResult({ ...result, error: "Something went wrong while saving. Choose the file again to check it.", refused: true });
    }
    busy.current = false;
    setApplying(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="CSV file" htmlFor="csv-file" hint={fileName && `Checked file: ${fileName}`} error={result.error} className="max-w-md">
        <Input id="csv-file" type="file" accept=".csv,text/csv" disabled={applying} onChange={choose} />
      </Field>
      {lines && (
        <>
          <FactRow>
            <FactCell label="New" value={count("create")} />
            <FactCell label="Changed" value={count("update")} />
            <FactCell label="No change" value={count("unchanged")} />
            <FactCell label="To fix" value={count("error")} />
          </FactRow>
          <DataTable data={rows} columns={columns} caption={`${rows.length} ${rows.length === 1 ? "line" : "lines"}`} />
          <div>
            <Button onClick={submit} disabled={applying || result.refused || changes === 0 || count("error") > 0}>
              Apply {changes} {changes === 1 ? "change" : "changes"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
