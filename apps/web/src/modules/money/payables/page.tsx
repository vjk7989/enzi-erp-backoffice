"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor } from "@enzi/domain/finance/money";
import { fromMinor } from "@enzi/domain/finance/money";
import { apAgeing, appliedCreditMinor, paymentsDue } from "@enzi/domain/finance/payables";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { Button, DataTable, ErrorState, FilterChips, SegmentedControl, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import { lessTds, runHooks, useOpenCredits, usePayableInvoices } from "../payment-runs/data";
import { Ageing } from "./ageing";
import { ApplyDialog, RefundDialog } from "./credit-actions";
import { Grni, grniRows } from "./grni";

const ALL = { pageSize: 10_000 } as const;
const TABS = [
  { value: "due", label: "Payments due" },
  { value: "ageing", label: "AP ageing" },
  { value: "credits", label: "Open credits" },
  { value: "grni", label: "GRNI" },
];

/** Money › Payables: what we owe suppliers, how old it is, credits to take off, and goods received without an invoice. Credits can be applied to an invoice or refunded by finance and the founder. */
export function Payables() {
  const m = useMasters();
  const payables = usePayableInvoices();
  const pos = poHooks.useList(ALL);
  const runs = runHooks.useList(ALL);
  const runList = useMemo(() => runs.data?.items ?? [], [runs.data]);
  const owed = useOpenCredits(runList);
  const { can } = useSession();
  const [acting, setActing] = useState<{ kind: "apply" | "refund"; id: string } | undefined>();
  const [tab, setTab] = useState("due");
  const [currency, setCurrency] = useState("all");
  const today = localToday();

  const queries = [payables, pos, runs];
  const failed = owed.isError || queries.some((q) => q.isError);
  const loading = owed.isPending || queries.some((q) => q.isPending) || m.loading;

  const view = useMemo(() => {
    const poList = pos.data?.items ?? [];
    return {
      due: paymentsDue(payables.data, runList, today),
      credits: owed.credits,
      ageing: apAgeing(payables.data, owed.all, today),
      grni: grniRows(poList, m.fx, today),
    };
  }, [payables.data, pos.data, runList, owed.credits, owed.all, m.fx, today]);

  const currencies = [...new Set(view.due.map((i) => i.currency))].sort();
  const due = currency === "all" ? view.due : view.due.filter((i) => i.currency === currency);
  const amount = (minor: number, ccy: string) => `${formatMinor(minor, ccy)} ${ccy}`;
  const symbol = (minor: number, ccy: string) => advanceMoney(fromMinor(minor, ccy), ccy);
  const dueAmount = (i: (typeof due)[number]) => {
    const applied = appliedCreditMinor(i.id, owed.all);
    if (applied === 0) return i.tdsMinor ? lessTds(i) : amount(i.totalMinor, i.currency);
    const net = i.tdsMinor ? `${lessTds(i)}, ` : `${symbol(i.totalMinor, i.currency)} `;
    return `${net}less ${symbol(applied, i.currency)} credits = ${symbol(i.totalMinor - applied, i.currency)}`;
  };
  const acted = acting && view.credits.find((c) => c.id === acting.id);

  return (
    <>
      <PageHeader eyebrow="Money" title="Payables" subtitle="What we owe suppliers. Singapore pays all suppliers." actions={<><Button asChild variant="outline"><Link href="/money/expenses">Direct expenses</Link></Button><Button asChild variant="outline"><Link href="/money/tds">TDS payable</Link></Button></>} />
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
                // Sorted by what is left to pay; the text shows how it was reached.
                { id: "amount", header: "Amount", accessorFn: (i) => i.totalMinor - appliedCreditMinor(i.id, owed.all), cell: ({ row: { original: i } }) => dueAmount(i) },
                {
                  id: "flag",
                  header: "Status",
                  accessorFn: (i) => (i.dueDate < today ? "Overdue" : "Not due"),
                  cell: ({ row: { original: i } }) => (i.dueDate < today ? <StatusPill tone="red">Overdue</StatusPill> : null),
                },
                { id: "statement", header: "Account", cell: ({ row: { original: i } }) => <Link href={`/money/payables/statement?supplier=${i.supplierId}`} className="text-sm font-medium text-primary-text underline">Statement</Link> },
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
              { id: "kind", header: "Kind", accessorFn: (n) => (n.type === "advance" ? "Advance" : n.type === "debit-note" ? "Debit note" : "Credit note") },
              ...(can("payment.prepare")
                ? [
                    {
                      id: "actions",
                      header: "Actions",
                      cell: ({ row: { original: n } }: { row: { original: (typeof view.credits)[number] } }) => (
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => setActing({ kind: "apply", id: n.id })}>
                            Apply to an invoice
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setActing({ kind: "refund", id: n.id })}>
                            Record a refund
                          </Button>
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        ) : (
          <Grni rows={view.grni} loading={loading} supplierName={m.supplierName} materialLabel={m.materialLabel} />
        )}
      </div>
      {acted && acting.kind === "apply" && <ApplyDialog credit={acted} invoices={view.due.filter((i) => i.poId !== "")} onClose={() => setActing(undefined)} />}
      {acted && acting.kind === "refund" && <RefundDialog credit={acted} onClose={() => setActing(undefined)} />}
    </>
  );
}
