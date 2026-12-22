"use client";

import { localToday } from "@enzi/domain/dates";
import { generalLedger } from "@enzi/domain/finance/general-ledger";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { Button, DataTable, EmptyState, ErrorState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, companyCode, journalHooks, periodHooks } from "../data";
import { COMPANY_IDS, sourceLabel } from "./shared";

const ALL = { pageSize: 10_000 } as const;

type Line = { date: string; number: string; memo: string; source: string; debit?: number; credit?: number; balance: number };

export function GeneralLedger() {
  const params = useSearchParams();
  const { company } = useMasters();
  const [companyId, setCompanyId] = useState<string>(() => COMPANY_IDS.find((c) => c === params.get("company")) ?? COMPANY_IDS[0]);
  const [account, setAccount] = useState(() => params.get("account") ?? "");
  const [pickedFrom, setFrom] = useState(() => params.get("from"));
  const [pickedTo, setTo] = useState(() => params.get("to"));
  const { chart, isPending: chartPending, isError: chartError } = useChart();
  const journals = journalHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const books = bookHooks.useList(ALL);

  const mine = (periods.data?.items ?? []).filter((p) => p.companyId === companyId).sort((a, b) => a.start.localeCompare(b.start));
  const current = mine.find((p) => p.start <= localToday() && localToday() <= p.end) ?? mine[0];
  const year = mine.filter((p) => p.fiscalYear === current?.fiscalYear);
  const from = pickedFrom ?? (year[0]?.start ?? "");
  const to = pickedTo ?? (year[year.length - 1]?.end ?? "");

  const loading = journals.isPending || periods.isPending || books.isPending || chartPending;
  const failed = journals.isError || periods.isError || books.isError || chartError;
  const ledger = !loading && account && from && to ? generalLedger(journals.data?.items ?? [], chart, { companyId, account, from, to }) : undefined;
  const lines: Line[] = ledger
    ? [
        { date: from, number: "", memo: "Opening balance", source: "", balance: ledger.opening },
        ...ledger.rows.map((r) => ({ ...r, source: sourceLabel(r) })),
        { date: to, number: "", memo: "Closing balance", source: "", balance: ledger.closing },
      ]
    : [];
  const ccy = books.data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";
  const money = (n: number | undefined) => (n === undefined ? "" : formatMinor(n, ccy));
  const accounts = [...chart].sort((a, b) => (a.code < b.code ? -1 : 1));
  const unknown = account && !chart.some((a) => a.code === account);

  const exportCsv = () => {
    const rows = ledger!.rows.map((r) => [r.date, r.number, r.memo, sourceLabel(r), fromMinor(r.debit, ccy), fromMinor(r.credit, ccy), fromMinor(r.balance, ccy)]);
    downloadCsv(`${companyCode(companyId)}-GL-${account}-${from}-${to}.csv`, toCsv(["Date", "Journal", "Memo", "Source", "Debit", "Credit", "Balance"], rows));
  };

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="General ledger"
        subtitle="Every entry of one account, with its running balance."
        back={{ label: "Trial balance", href: "/money/journals/trial-balance" }}
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={!ledger || failed}>
            Download CSV
          </Button>
        }
      />
      <div className="mt-6 flex flex-wrap gap-4">
        <Field label="Company" htmlFor="gl-company">
          <Select
            value={companyId}
            onValueChange={(v) => {
              setCompanyId(v);
              setFrom(null);
              setTo(null);
            }}
          >
            <SelectTrigger id="gl-company" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COMPANY_IDS.map((c) => (
                <SelectItem key={c} value={c}>
                  {company(c)?.name ?? companyCode(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Account" htmlFor="gl-account">
          <Select value={account} onValueChange={setAccount}>
            <SelectTrigger id="gl-account" className="w-72">
              <SelectValue placeholder="Choose an account" />
            </SelectTrigger>
            <SelectContent>
              {unknown && <SelectItem value={account}>{`${account} Unknown account`}</SelectItem>}
              {accounts.map((a) => (
                <SelectItem key={a.code} value={a.code}>
                  {`${a.code} ${a.name}${a.status === "retired" ? " (retired)" : ""}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="From" htmlFor="gl-from">
          <Input id="gl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </Field>
        <Field label="To" htmlFor="gl-to">
          <Input id="gl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </Field>
      </div>
      <div className="mt-6">
        {failed ? (
          <ErrorState
            message="The ledger could not be loaded."
            onRetry={() => {
              void journals.refetch();
              void periods.refetch();
              void books.refetch();
            }}
          />
        ) : !account ? (
          <EmptyState title="Choose an account to see its ledger." />
        ) : !loading && (!from || !to) ? (
          <EmptyState title="Choose a date range." />
        ) : (
          <DataTable
            caption="General ledger"
            data={lines}
            loading={loading}
            searchable
            columns={[
              { id: "date", header: "Date", accessorFn: (r) => r.date, enableSorting: false, cell: ({ row: { original: r } }) => r.date },
              {
                id: "number",
                header: "Journal",
                accessorFn: (r) => r.number,
                enableSorting: false,
                cell: ({ row: { original: r } }) =>
                  r.number ? (
                    <Link href={recordHref("journals", r.number)} className="font-semibold text-primary-text underline">
                      {r.number}
                    </Link>
                  ) : null,
              },
              { id: "memo", header: "Memo", accessorFn: (r) => r.memo, enableSorting: false, cell: ({ row: { original: r } }) => r.memo },
              { id: "source", header: "Source", accessorFn: (r) => r.source, enableSorting: false, cell: ({ row: { original: r } }) => r.source },
              { id: "debit", header: "Debit", accessorFn: (r) => r.debit ?? "", enableSorting: false, cell: ({ row: { original: r } }) => money(r.debit), meta: { numeric: true } },
              { id: "credit", header: "Credit", accessorFn: (r) => r.credit ?? "", enableSorting: false, cell: ({ row: { original: r } }) => money(r.credit), meta: { numeric: true } },
              { id: "balance", header: "Balance", accessorFn: (r) => r.balance, enableSorting: false, cell: ({ row: { original: r } }) => money(r.balance), meta: { numeric: true } },
            ]}
          />
        )}
      </div>
    </>
  );
}
