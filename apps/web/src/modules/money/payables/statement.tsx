"use client";

import { localToday } from "@enzi/domain/dates";
import { fromMinor } from "@enzi/domain/finance/money";
import { vendorStatement, type StatementKind } from "@enzi/domain/finance/vendor-statement";
import { Button, DataTable, EmptyState, ErrorState, Field, Input, SelectFilter, formatDate } from "@enzi/ui";
import { useState, type ComponentProps } from "react";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { invoiceHooks } from "../../buying/invoices/data";
import { poHooks } from "../../buying/purchase-orders/data";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { runHooks, toPayableInvoice, useOpenCredits } from "../payment-runs/data";
import { creditEventRepo } from "./credits";

const ALL = { pageSize: 10_000 } as const;
const eventHooks = createEntityHooks("money-credit-events", creditEventRepo);
const DOCUMENT: Record<StatementKind, string> = {
  invoice: "Invoice",
  "debit-note": "Debit note",
  "credit-note-request": "Credit note",
  advance: "Advance",
  payment: "Payment",
  refund: "Refund",
};

interface Line {
  date: string;
  document: string;
  reference: string;
  debit?: number;
  credit?: number;
  balance: number;
}

/** One currency's statement, each row already named by its kind of document. */
export interface CurrencyStatement {
  currency: string;
  opening: number;
  rows: { date: string; document: string; reference: string; debit: number; credit: number; balance: number }[];
  closing: number;
}

const linesOf = (s: CurrencyStatement, from: string, to: string): Line[] => [
  { date: from, document: "Opening balance", reference: "", balance: s.opening },
  ...s.rows.map((r) => ({ date: r.date, document: r.document, reference: r.reference, debit: r.debit || undefined, credit: r.credit || undefined, balance: r.balance })),
  { date: to, document: "Closing balance", reference: "", balance: s.closing },
];

const columnsFor = (ccy: string): ComponentProps<typeof DataTable<Line>>["columns"] => {
  // Grouped as the rest of Money: Indian commas for rupees, western for the others. The CSV stays plain.
  const grouped = (minor: number) => fromMinor(minor, ccy).toLocaleString(ccy === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (id: "debit" | "credit" | "balance", header: string) => ({
    id,
    header,
    enableSorting: false,
    meta: { numeric: true },
    accessorFn: (l: Line) => (l[id] === undefined ? "" : grouped(l[id])),
  });
  return [
    { id: "date", header: "Date", enableSorting: false, accessorFn: (l) => formatDate(l.date) },
    { id: "document", header: "Document", enableSorting: false, accessorFn: (l) => l.document },
    { id: "reference", header: "Reference", enableSorting: false, accessorFn: (l) => l.reference },
    money("debit", "Debit"),
    money("credit", "Credit"),
    money("balance", "Balance"),
  ];
};

/** One table per currency with opening and closing balance, each with its CSV download. */
export function StatementTables({ partyId, from, to, statements }: { partyId: string; from: string; to: string; statements: CurrencyStatement[] }) {
  const download = (currency: string, lines: Line[]) => {
    const plain = (minor: number | undefined) => (minor === undefined ? "" : fromMinor(minor, currency));
    downloadCsv(
      `statement-${partyId}-${currency}-${from}-${to}.csv`,
      toCsv(
        ["Date", "Document", "Reference", "Debit", "Credit", "Balance"],
        lines.map((l) => [l.date, l.document, l.reference, plain(l.debit), plain(l.credit), plain(l.balance)]),
      ),
    );
  };

  return statements.map((s) => {
    const lines = linesOf(s, from, to);
    return (
      <section key={s.currency} aria-label={`Statement in ${s.currency}`} className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">{s.currency}</h3>
          <Button size="sm" variant="outline" onClick={() => download(s.currency, lines)}>
            Download CSV
          </Button>
        </div>
        <DataTable caption={`Statement in ${s.currency}`} data={lines} columns={columnsFor(s.currency)} />
      </section>
    );
  });
}

/** Money › Payables › Statement: one supplier's invoices, credits, payments and refunds with a running balance, one statement per currency (ADR-217). */
export function SupplierStatement({ supplier }: { supplier?: string }) {
  const m = useMasters();
  const invoices = invoiceHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const runs = runHooks.useList(ALL);
  const runList = runs.data?.items ?? [];
  const owed = useOpenCredits(runList);
  const events = eventHooks.useList(ALL);
  const [supplierId, setSupplierId] = useState(supplier ?? "");
  const today = localToday();
  const year = Number(today.slice(0, 4));
  const fyStart = `${today.slice(5, 7) >= "04" ? year : year - 1}-04-01`;
  const [fromInput, setFrom] = useState(fyStart);
  const [toInput, setTo] = useState(today);
  const from = fromInput || fyStart;
  const to = toInput || today;

  const queries = [invoices, pos, runs, events];
  const failed = owed.isError || queries.some((q) => q.isError);
  const loading = owed.isPending || queries.some((q) => q.isPending) || m.loading;
  const chosen = m.suppliers.find((s) => s.id === supplierId);

  const payInvoices = (invoices.data?.items ?? []).flatMap((i) => {
    const po = pos.data?.items.find((p) => p.id === i.poId);
    return po ? [{ ...toPayableInvoice(i, po), invoiceDate: i.invoiceDate }] : [];
  });
  const used = new Set(
    [
      ...payInvoices.filter((i) => i.supplierId === supplierId),
      ...owed.all.filter((n) => n.supplierId === supplierId),
      ...runList.filter((r) => r.items.some((i) => i.supplierId === supplierId)),
    ].map((d) => d.currency),
  );
  const currencies = used.size > 0 ? [...used].sort() : chosen ? [chosen.currency] : [];
  const statements = currencies.map((currency) => {
    const s = vendorStatement({ invoices: payInvoices, notes: owed.all, runs: runList, events: events.data?.items ?? [], supplierId, currency, from, to });
    return { ...s, currency, rows: s.rows.map((r) => ({ ...r, document: DOCUMENT[r.kind] })) };
  });

  return (
    <>
      <PageHeader eyebrow="Money" title="Supplier statement" subtitle="Invoices, credits, payments and refunds, with what we owe after each." back={{ label: "Payables", href: "/money/payables" }} />
      <div className="mt-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <SelectFilter
            label="Supplier"
            allLabel="No supplier"
            options={m.suppliers.map((s) => ({ value: s.id, label: s.name }))}
            value={supplierId || "all"}
            onValueChange={(v) => setSupplierId(v === "all" ? "" : v)}
          />
          <Field label="From" htmlFor="statement-from">
            <Input id="statement-from" type="date" value={fromInput} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To" htmlFor="statement-to">
            <Input id="statement-to" type="date" value={toInput} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {failed ? (
          <ErrorState message="The statement could not be loaded." onRetry={() => queries.forEach((q) => void q.refetch())} />
        ) : !loading && !chosen ? (
          <EmptyState title="Choose a supplier." />
        ) : loading ? (
          <DataTable caption="Statement" data={[]} columns={columnsFor("INR")} loading />
        ) : (
          <StatementTables partyId={supplierId} from={from} to={to} statements={statements} />
        )}
      </div>
    </>
  );
}
