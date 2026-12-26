"use client";

import { readCsv } from "@enzi/domain/csv";
import { localToday } from "@enzi/domain/dates";
import type { BankAccount } from "@enzi/domain/finance/bank-account";
import { bankEntries } from "@enzi/domain/finance/bank-match";
import {
  DEFAULT_MAPPING,
  demoStatementCsv,
  parseStatement,
  StatementMappingSchema,
  type StatementMapping,
} from "@enzi/domain/finance/bank-statement";
import { amountText } from "@enzi/domain/finance/chart";
import { Button, DataTable, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";

import { bookHooks, journalHooks } from "../data";
import { bankHooks } from "./data";
import { importStatement, lineHooks } from "./lines";

const ALL = { pageSize: 10_000 } as const;
const back = { label: "Money · Bank and cash", href: "/money/bank" };
const NONE = "__none";

/** Money › Bank and cash › account › Import statement. */
export function ImportPage({ id }: { id: string }) {
  const { can } = useSession();
  const q = bankHooks.useOne(id);
  return (
    <RecordGate
      allowed={can("money.post")}
      id={id}
      isPending={q.isPending}
      record={q.data}
      noun="bank account"
      back={back}
      readOnlyText="Only finance or the founder can import statements."
    >
      {(account) => <Fields account={account!} />}
    </RecordGate>
  );
}

const fromMapping = (m: StatementMapping) => ({
  headerLine: String(m.headerLine),
  dateFormat: m.dateFormat,
  layout: m.amount ? "one" : "two",
  date: m.date,
  description: m.description,
  reference: m.reference ?? "",
  amount: m.amount ?? "Amount",
  debit: m.debit ?? "Debit",
  credit: m.credit ?? "Credit",
});

function Fields({ account }: { account: BankAccount }) {
  const { user } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const lines = lineHooks.useList({ filters: { accountId: account.id }, pageSize: 100_000 });
  const [text, setText] = useState("");
  const [map, setMap] = useState(() => fromMapping(account.mapping ?? DEFAULT_MAPPING));
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const currency = books.data?.items.find((b) => b.companyId === account.companyId)?.currency;
  const view = `/money/bank/view?id=${account.id}`;
  const set = (patch: Partial<typeof map>) => {
    setMap((m) => ({ ...m, ...patch }));
    setRefusal(null);
  };

  const headerLine = Math.max(1, Math.trunc(Number(map.headerLine)) || 1);
  // The preamble is blanked, not cut, so that an error names the file's own line.
  const table = useMemo(
    () => readCsv(text.split(/\r\n|\r|\n/).map((l, i) => (i < headerLine - 1 ? "" : l)).join("\n")),
    [text, headerLine],
  );
  const headings = useMemo(() => ("error" in table ? [] : table.headings.filter((h) => h !== "")), [table]);
  /** Why the file cannot be read at all; no choice of columns would help. */
  const fileError = text.trim() && "error" in table ? table.error : undefined;
  /** The heading the file has for this name, or "" when it has none. */
  const found = (name: string) => headings.find((h) => h.toLowerCase() === name.toLowerCase()) ?? "";

  const chosen = {
    headerLine,
    dateFormat: map.dateFormat,
    date: found(map.date),
    description: found(map.description),
    reference: found(map.reference) || undefined,
    ...(map.layout === "one" ? { amount: found(map.amount) } : { debit: found(map.debit), credit: found(map.credit) }),
  };
  const checked = StatementMappingSchema.safeParse(chosen);
  const mapping = checked.success ? checked.data : undefined;
  const key = JSON.stringify(mapping);
  // Keyed on the mapping's content, so that the preview keeps its rows (and page) between renders.
  const result = useMemo(() => (key && text.trim() ? parseStatement(text, JSON.parse(key) as StatementMapping) : undefined), [text, key]);
  const preview = useMemo(() => (result && "lines" in result ? result.lines : []), [result]);

  const loadDemo = () => {
    const matched = new Set((lines.data?.items ?? []).flatMap((l) => l.match?.journals ?? []));
    const today = localToday();
    const open = bankEntries(account, journals.data?.items ?? [], matched).filter((e) => !matched.has(e.journal) && e.date <= today);
    if (open.length === 0) {
      return setRefusal("The books have no open entry for this account, so there is no demo statement yet. Post a settlement on Money > Store money first.");
    }
    setText(
      demoStatementCsv(
        open.map((e) => ({ date: e.date, amountMinor: e.amountMinor, text: e.memo, ...(e.source?.type === "settlement" && { group: e.date }) })),
      ),
    );
    set(fromMapping(DEFAULT_MAPPING));
  };

  const submit = async () => {
    if (!text.trim()) return setRefusal("Choose a file or paste the statement.");
    if (!mapping) return setRefusal(fileError ?? "Choose the columns.");
    setPending(true);
    try {
      const res = await importStatement(account.id, text, mapping, { user, at: new Date().toISOString() });
      if (!res.ok) return setRefusal(res.error);
      await Promise.all(["bank-lines", "bank-accounts"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      const counted = (n: number, rest: string) => `${n} ${n === 1 ? "line was" : "lines were"} ${rest}.`;
      toast([counted(res.added, "imported"), res.alreadyImported ? counted(res.alreadyImported, "already imported") : ""].join(" ").trim());
      router.push(view);
    } finally {
      setPending(false);
    }
  };

  const column = (field: "date" | "description" | "reference" | "amount" | "debit" | "credit", label: string, optional = false) => (
    <Field label={label} htmlFor={`im-${field}`}>
      <Select value={found(map[field]) || (optional ? NONE : "")} onValueChange={(v) => set({ [field]: v === NONE ? "" : v })}>
        <SelectTrigger id={`im-${field}`}>
          <SelectValue placeholder="Choose a column" />
        </SelectTrigger>
        <SelectContent>
          {optional && <SelectItem value={NONE}>None</SelectItem>}
          {headings.map((h) => (
            <SelectItem key={h} value={h}>
              {h}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <div className="flex flex-col gap-6">
      <FormScreen
        eyebrow="Money"
        title={`Import statement: ${account.name}`}
        subtitle="A CSV file from the bank, at most 500 rows."
        back={{ label: account.name, href: view }}
        onSubmit={submit}
        pending={pending}
        submitLabel="Import"
        cancelHref={view}
      >
        <Field label="Statement file" htmlFor="im-file">
          <Input
            id="im-file"
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              if (!file) return;
              setText(await file.text());
              setRefusal(null);
            }}
          />
        </Field>
        <Field label="Or paste the statement" htmlFor="im-text">
          <Textarea
            id="im-text"
            rows={6}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setRefusal(null);
            }}
          />
        </Field>
        <Button type="button" variant="outline" disabled={journals.isPending || lines.isPending} onClick={loadDemo}>
          Load demo statement
        </Button>
        <Field label="Heading line" htmlFor="im-header" hint="The line of the file that holds the column headings.">
          <Input id="im-header" type="number" min={1} value={map.headerLine} onChange={(e) => set({ headerLine: e.target.value })} />
        </Field>
        {column("date", "Date column")}
        <Field label="Date format" htmlFor="im-format">
          <Select value={map.dateFormat} onValueChange={(v) => set({ dateFormat: v as StatementMapping["dateFormat"] })}>
            <SelectTrigger id="im-format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {StatementMappingSchema.shape.dateFormat.options.map((f) => (
                <SelectItem key={f} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {column("description", "Description column")}
        {column("reference", "Reference column", true)}
        <Field label="Amounts" htmlFor="im-layout">
          <Select value={map.layout} onValueChange={(v) => set({ layout: v })}>
            <SelectTrigger id="im-layout">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="one">One amount column</SelectItem>
              <SelectItem value="two">Debit and credit columns</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {map.layout === "one" ? (
          column("amount", "Amount column")
        ) : (
          <>
            {column("debit", "Debit column")}
            {column("credit", "Credit column")}
          </>
        )}
        {(refusal ?? fileError ?? (result && "error" in result ? result.error : null)) && (
          <p role="alert" className="text-sm text-destructive">
            {refusal ?? fileError ?? (result && "error" in result ? result.error : null)}
          </p>
        )}
      </FormScreen>
      {fileError && <p className="text-sm text-muted-foreground">No preview. {fileError}</p>}
      {preview.length > 0 && (
        <DataTable
          caption={`Preview: ${preview.length} ${preview.length === 1 ? "line" : "lines"}`}
          data={preview}
          columns={[
            { id: "line", header: "File line", accessorFn: (l) => l.line },
            { id: "date", header: "Date", accessorFn: (l) => l.date },
            { id: "description", header: "Description", accessorFn: (l) => l.description },
            { id: "reference", header: "Reference", accessorFn: (l) => l.reference ?? "" },
            { id: "amount", header: "Amount", accessorFn: (l) => amountText(l.amountMinor, currency) },
          ]}
        />
      )}
    </div>
  );
}
