"use client";

import { amountText } from "@enzi/domain/finance/chart";
import { trialBalance } from "@enzi/domain/finance/journal";
import { Button, SelectFilter, StatusPill } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, journalHooks } from "../data";
import { bankHooks } from "./data";

const ALL = { pageSize: 10_000 } as const;
const KINDS = { bank: "Bank", cash: "Cash" } as const;

/** Money › Bank and cash: every bank and cash account with its balance in the books. */
export function BankList() {
  const { can } = useSession();
  const { companies } = useMasters();
  const accounts = bankHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const { chart, isPending: chartPending, isError: chartError } = useChart();
  const [companyId, setCompanyId] = useState("all");
  const manage = can("money.post");

  // Stable until the data changes: a table resets to its first page when its rows change identity.
  const all = useMemo(
    () =>
      (accounts.data?.items ?? []).map((a) => {
        const rows = trialBalance(journals.data?.items ?? [], { companyId: a.companyId, from: "0001-01-01", to: "9999-12-31" }, chart);
        const currency = books.data?.items.find((b) => b.companyId === a.companyId)?.currency;
        return {
          ...a,
          company: companies.find((c) => c.id === a.companyId)?.name ?? a.companyId,
          balance: amountText(rows.find((r) => r.code === a.ledgerCode)?.closing ?? 0, currency),
          state: chart.find((c) => c.code === a.ledgerCode)?.status === "retired" ? "Closed" : "Active",
        };
      }),
    [accounts.data, journals.data, books.data, chart, companies],
  );
  const rows = useMemo(() => (companyId === "all" ? all : all.filter((r) => r.companyId === companyId)), [all, companyId]);

  return (
    <ListScreen
      eyebrow="Money"
      title="Bank and cash"
      subtitle="The bank and cash accounts of each company."
      back={{ label: "Money", href: "/money" }}
      actions={
        <>
          <Button asChild variant="outline">
            <Link href="/money/bank/transfers">Transfers</Link>
          </Button>
          {manage && (
            <Button asChild>
              <Link href="/money/bank/new">New account</Link>
            </Button>
          )}
        </>
      }
      filters={
        <SelectFilter
          label="Company"
          allLabel="All companies"
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          value={companyId}
          onValueChange={setCompanyId}
        />
      }
      rows={rows}
      total={all.length}
      noun="accounts"
      loading={accounts.isPending || journals.isPending || books.isPending || chartPending}
      error={accounts.isError || journals.isError || books.isError || chartError ? "The bank accounts could not be loaded." : undefined}
      onRetry={() => void accounts.refetch()}
      emptyText="No accounts."
      columns={[
        {
          id: "name",
          header: "Name",
          accessorFn: (a) => a.name,
          cell: ({ row: { original: a } }) => (
            <Link href={`/money/bank/view?id=${a.id}`} className="font-semibold text-primary-text underline">
              {a.name}
            </Link>
          ),
        },
        { id: "company", header: "Company", accessorFn: (a) => a.company },
        { id: "kind", header: "Kind", accessorFn: (a) => KINDS[a.kind] },
        { id: "balance", header: "Book balance", accessorFn: (a) => a.balance },
        {
          id: "state",
          header: "State",
          accessorFn: (a) => a.state,
          cell: ({ row: { original: a } }) => <StatusPill tone={a.state === "Closed" ? "neutral" : "green"}>{a.state}</StatusPill>,
        },
        ...(manage
          ? [
              {
                id: "actions",
                header: "Actions",
                cell: ({ row: { original: a } }: { row: { original: (typeof all)[number] } }) => (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/money/bank/edit?id=${a.id}`} aria-label={`Edit ${a.name}, ${a.company}`}>Edit</Link>
                  </Button>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}
