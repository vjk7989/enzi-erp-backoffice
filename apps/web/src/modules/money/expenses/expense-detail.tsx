"use client";

import { expenseTotals } from "@enzi/domain/finance/expense";
import { Button, DataTable, EmptyState, FactCell, FactRow, Skeleton, StatusPill } from "@enzi/ui";
import Link from "next/link";

import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { journalHooks } from "../data";
import { expenseHooks, expenseMoney, useBookCurrency } from "./data";

const back = { label: "Money · Direct expenses", href: "/money/expenses" };
const ALL = { pageSize: 10_000 } as const;

/** One expense: its facts, lines, totals and journal. Read only. */
export function ExpenseDetail({ id }: { id: string }) {
  const q = expenseHooks.useOne(id);
  const journals = journalHooks.useList(ALL);
  const m = useMasters();
  const { chart } = useChart();
  const e = q.data;
  const ccy = useBookCurrency(e?.companyId ?? "co-in");
  if (q.isPending || journals.isPending) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!e) {
    return (
      <EmptyState
        title="We could not find that expense."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to direct expenses</Link>
          </Button>
        }
      />
    );
  }
  const reversal = (journals.data?.items ?? []).find((j) => j.companyId === e.companyId && j.reversalOf === e.journalNumber);
  const totals = expenseTotals(e);
  const nameOf = (code: string) => `${code} ${chart.find((c) => c.code === code)?.name ?? ""}`.trim();
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        eyebrow="Money"
        title={`${e.number} · ${e.payee}`}
        back={back}
        actions={reversal ? <StatusPill tone="neutral">Reversed</StatusPill> : <StatusPill tone="green">Posted</StatusPill>}
      />
      <FactRow>
        <FactCell label="Date" value={e.date} />
        <FactCell label="Company" value={m.company(e.companyId)?.name ?? e.companyId} />
        <FactCell label="Paid from" value={nameOf(e.paidFrom)} />
        <FactCell label="Store" value={e.storeId ? (m.location(e.storeId)?.name ?? e.storeId) : "—"} />
        <FactCell label="Reference" value={e.reference?.trim() || "—"} />
        <FactCell
          label="Journal"
          value={
            <Link href={recordHref("journals", e.journalNumber)} className="text-primary-text underline">
              {e.journalNumber}
            </Link>
          }
        />
      </FactRow>
      <DataTable
        caption="Lines"
        data={e.lines}
        columns={[
          { id: "account", header: "Account", accessorFn: (l) => nameOf(l.account) },
          { id: "what", header: "What for", accessorFn: (l) => l.what },
          { id: "amount", header: "Amount", accessorFn: (l) => expenseMoney(l.amount, ccy) },
          { id: "pct", header: "GST %", accessorFn: (l) => l.gstPct },
          { id: "gst", header: "GST", accessorFn: (l) => expenseMoney(expenseTotals({ lines: [l] }).gst, ccy) },
        ]}
      />
      <FactRow className="max-w-lg">
        <FactCell label="Amount" value={expenseMoney(totals.amount, ccy)} />
        <FactCell label="GST" value={expenseMoney(totals.gst, ccy)} />
        <FactCell label="Total" value={expenseMoney(totals.total, ccy)} />
      </FactRow>
      {reversal ? (
        <p className="text-sm">
          Reversed by{" "}
          <Link href={recordHref("journals", reversal.number)} className="font-semibold text-primary-text underline">
            {reversal.number}
          </Link>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Reverse it in Money › Journals to correct it.</p>
      )}
    </div>
  );
}
