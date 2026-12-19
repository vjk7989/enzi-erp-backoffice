"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor } from "@enzi/domain/finance/money";
import { apAgeing, openCredits, paymentsDue } from "@enzi/domain/finance/payables";
import { Button, DataTable, ErrorState, FilterChips, SegmentedControl, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { invoiceHooks } from "../../buying/invoices/data";
import { poHooks } from "../../buying/purchase-orders/data";
import { returnHooks } from "../../buying/returns/data";
import { runHooks, toPayableInvoice, toPayableNote } from "../payment-runs/data";
import { Ageing } from "./ageing";
import { Grni, grniRows } from "./grni";

const ALL = { pageSize: 10_000 } as const;
const TABS = [
  { value: "due", label: "Payments due" },
  { value: "ageing", label: "AP ageing" },
  { value: "credits", label: "Open credits" },
  { value: "grni", label: "GRNI" },
];

/** Money › Payables: what we owe suppliers, how old it is, credits to take off, and goods received without an invoice. Read only. */
export function Payables() {
  const m = useMasters();
  const invoices = invoiceHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const returns = returnHooks.useList(ALL);
  const runs = runHooks.useList(ALL);
  const [tab, setTab] = useState("due");
  const [currency, setCurrency] = useState("all");
  const today = localToday();

  const queries = [invoices, pos, returns, runs];
  const failed = queries.some((q) => q.isError);
  const loading = queries.some((q) => q.isPending) || m.loading;

  const view = useMemo(() => {
    const poList = pos.data?.items ?? [];
    const payInvoices = (invoices.data?.items ?? []).flatMap((i) => {
      const po = poList.find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    });
    const notes = (returns.data?.items ?? []).map(toPayableNote);
    const runList = runs.data?.items ?? [];
    return {
      due: paymentsDue(payInvoices, runList, today),
      credits: openCredits(notes, runList),
      ageing: apAgeing(payInvoices, notes, today),
      grni: grniRows(poList, m.fx, today),
    };
  }, [invoices.data, pos.data, returns.data, runs.data, m.fx, today]);

  const currencies = [...new Set(view.due.map((i) => i.currency))].sort();
  const due = currency === "all" ? view.due : view.due.filter((i) => i.currency === currency);
  const amount = (minor: number, ccy: string) => `${formatMinor(minor, ccy)} ${ccy}`;

  return (
    <>
      <PageHeader eyebrow="Money" title="Payables" subtitle="What we owe suppliers. Singapore pays all suppliers." actions={<Button asChild variant="outline"><Link href="/money/expenses">Direct expenses</Link></Button>} />
      <div className="mt-6 flex flex-col gap-4">
        <SegmentedControl aria-label="Payables view" options={TABS} value={tab} onValueChange={setTab} />
        {failed ? (
          <ErrorState message="Payables could not be loaded." onRetry={() => queries.forEach((q) => void q.refetch())} />
        ) : tab === "due" ? (
          <>
            <FilterChips
              aria-label="Currency"
              options={[{ value: "all", label: "All currencies" }, ...currencies.map((c) => ({ value: c, label: c }))]}
              value={currency}
              onValueChange={setCurrency}
            />
            <DataTable
              caption="Payments due"
              data={due}
              loading={loading}
              emptyText="Nothing is due."
              columns={[
                { id: "supplier", header: "Supplier", accessorFn: (i) => m.supplierName(i.supplierId) },
                { id: "invoice", header: "Invoice", accessorFn: (i) => i.number },
                { id: "due", header: "Due date", accessorFn: (i) => i.dueDate, cell: ({ row: { original: i } }) => formatDate(i.dueDate) },
                { id: "amount", header: "Amount", accessorFn: (i) => amount(i.totalMinor, i.currency) },
                {
                  id: "flag",
                  header: "Status",
                  accessorFn: (i) => (i.dueDate < today ? "Overdue" : "Not due"),
                  cell: ({ row: { original: i } }) => (i.dueDate < today ? <StatusPill tone="red">Overdue</StatusPill> : null),
                },
              ]}
            />
          </>
        ) : tab === "ageing" ? (
          <Ageing ageing={view.ageing} supplierName={m.supplierName} />
        ) : tab === "credits" ? (
          <DataTable
            caption="Open credits"
            data={view.credits}
            loading={loading}
            emptyText="No open credits."
            columns={[
              { id: "supplier", header: "Supplier", accessorFn: (n) => m.supplierName(n.supplierId) },
              { id: "note", header: "Debit note", accessorFn: (n) => n.number },
              { id: "raised", header: "Raised", accessorFn: (n) => n.raisedOn, cell: ({ row: { original: n } }) => formatDate(n.raisedOn) },
              { id: "amount", header: "Credit", accessorFn: (n) => amount(n.totalMinor, n.currency) },
            ]}
          />
        ) : (
          <Grni rows={view.grni} loading={loading} supplierName={m.supplierName} materialLabel={m.materialLabel} />
        )}
      </div>
    </>
  );
}
