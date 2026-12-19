"use client";

import { can } from "@enzi/domain/access";
import { expenseTotals, type Expense } from "@enzi/domain/finance/expense";
import { isReversed } from "@enzi/domain/finance/journal";
import { Button, DataTable, EmptyState, ErrorState, StatusPill } from "@enzi/ui";
import Link from "next/link";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, companyCode, journalHooks } from "../data";
import { expenseHooks, expenseHref, expenseMoney } from "./data";

const ALL = { pageSize: 10_000 } as const;

/** Money › Direct expenses: every expense recorded, newest first. Read only; a mistake is reversed in Journals. */
export function ExpensesPage() {
  const { user } = useSession();
  const m = useMasters();
  const expenses = expenseHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const { chart } = useChart();
  const rows = [...(expenses.data?.items ?? [])].sort((a, b) => (a.date === b.date ? (a.number < b.number ? 1 : -1) : a.date < b.date ? 1 : -1));
  const accountLabel = (code: string) => `${code} ${chart.find((c) => c.code === code)?.name ?? ""}`.trim();
  const currencyOf = (e: Expense) => books.data?.items.find((b) => b.companyId === e.companyId)?.currency ?? "INR";
  const reversed = (e: Expense) => isReversed({ number: e.journalNumber, companyId: e.companyId }, journals.data?.items ?? []);
  const failed = expenses.isError || journals.isError;
  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Direct expenses"
        subtitle="Costs paid straight from the bank, without a supplier bill to approve."
        back={{ label: "Money · Payables", href: "/money/payables" }}
        actions={
          can(user, "money.post") ? (
            <Button asChild>
              <Link href="/money/expenses/new">Record an expense</Link>
            </Button>
          ) : undefined
        }
      />
      <div className="mt-6">
        {failed ? (
          <ErrorState message="The expenses could not be loaded." onRetry={() => void expenses.refetch()} />
        ) : !expenses.isPending && rows.length === 0 ? (
          <EmptyState title="No expenses recorded yet." description="Record rent, courier and other costs paid straight from the bank." />
        ) : (
          <DataTable
            caption="Direct expenses"
            data={rows}
            loading={expenses.isPending || journals.isPending}
            columns={[
              {
                id: "number",
                header: "Number",
                accessorFn: (e) => e.number,
                cell: ({ row: { original: e } }) => (
                  <Link href={expenseHref(e.id)} className="font-semibold text-primary-text underline">
                    {e.number}
                  </Link>
                ),
              },
              { id: "date", header: "Date", accessorFn: (e) => e.date },
              { id: "company", header: "Company", accessorFn: (e) => companyCode(e.companyId) },
              { id: "payee", header: "Paid to", accessorFn: (e) => e.payee },
              {
                id: "for",
                header: "For",
                accessorFn: (e) => `${accountLabel(e.lines[0]?.account ?? "")}${e.lines.length > 1 ? ` +${e.lines.length - 1} more` : ""}`,
              },
              { id: "store", header: "Store", accessorFn: (e) => (e.storeId ? (m.location(e.storeId)?.name ?? e.storeId) : "") },
              { id: "total", header: "Total", accessorFn: (e) => expenseMoney(expenseTotals(e).total, currencyOf(e)) },
              {
                id: "status",
                header: "Status",
                accessorFn: (e) => (reversed(e) ? "Reversed" : "Posted"),
                cell: ({ row: { original: e } }) => (reversed(e) ? <StatusPill tone="neutral">Reversed</StatusPill> : <StatusPill tone="green">Posted</StatusPill>),
              },
            ]}
          />
        )}
      </div>
    </>
  );
}
