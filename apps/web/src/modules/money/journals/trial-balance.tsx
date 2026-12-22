"use client";

import { localToday } from "@enzi/domain/dates";
import { trialBalance, type TrialRow } from "@enzi/domain/finance/journal";
import { formatMinor } from "@enzi/domain/finance/money";
import { DataTable, ErrorState, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, companyCode, fiscalYearCode, journalHooks, periodHooks } from "../data";
import { COMPANY_IDS } from "./shared";

const ALL = { pageSize: 10_000 } as const;

type ChartLike = ReturnType<typeof useChart>["chart"];
type Line = TrialRow & { heading?: boolean; child?: boolean; retired?: boolean };

/** Each heading row (subtotal of its children) followed by its children; other accounts stand alone; all in code order. */
function withHeadings(rows: readonly TrialRow[], chart: ChartLike): Line[] {
  const retired = (code: string) => chart.find((a) => a.code === code)?.status === "retired";
  const groups = new Map<string, TrialRow[]>();
  const top: { code: string; lines: Line[] }[] = [];
  for (const r of rows) {
    if (r.parentCode && chart.some((a) => a.code === r.parentCode)) groups.set(r.parentCode, [...(groups.get(r.parentCode) ?? []), r]);
    else top.push({ code: r.code, lines: [{ ...r, retired: retired(r.code) }] });
  }
  for (const [code, kids] of groups) {
    const h = chart.find((a) => a.code === code)!;
    const sum = (f: (r: TrialRow) => number) => kids.reduce((n, r) => n + f(r), 0);
    const heading: Line = { code, name: h.name, type: h.type, subType: h.subType, opening: sum((r) => r.opening), debit: sum((r) => r.debit), credit: sum((r) => r.credit), closing: sum((r) => r.closing), heading: true, retired: h.status === "retired" };
    top.push({ code, lines: [heading, ...kids.map((k): Line => ({ ...k, child: true, retired: retired(k.code) }))] });
  }
  return top.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)).flatMap((g) => g.lines);
}

export function TrialBalance() {
  const { company } = useMasters();
  const [companyId, setCompanyId] = useState<string>(COMPANY_IDS[0]);
  const [scope, setScope] = useState("");
  const { chart, isPending: chartPending } = useChart();
  const journals = journalHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const books = bookHooks.useList(ALL);

  const mine = (periods.data?.items ?? []).filter((p) => p.companyId === companyId).sort((a, b) => a.start.localeCompare(b.start));
  const years = [...new Set(mine.map((p) => p.fiscalYear))];
  const todayPeriod = mine.find((p) => p.start <= localToday() && localToday() <= p.end);
  const chosen = scope || (todayPeriod ? `fy:${todayPeriod.fiscalYear}` : years[0] !== undefined ? `fy:${years[0]}` : "");
  const inScope = chosen.startsWith("fy:") ? mine.filter((p) => p.fiscalYear === Number(chosen.slice(3))) : mine.filter((p) => p.id === chosen);
  const range = inScope.length > 0 ? { companyId, from: inScope[0]!.start, to: inScope[inScope.length - 1]!.end } : undefined;
  const rows = range && !chartPending ? trialBalance(journals.data?.items ?? [], range, chart) : [];
  const lines = withHeadings(rows, chart);
  const ccy = books.data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";
  const totalDebit = rows.reduce((n, r) => n + r.debit, 0);
  const totalCredit = rows.reduce((n, r) => n + r.credit, 0);
  const money = (n: number) => formatMinor(n, ccy);

  return (
    <>
      <PageHeader eyebrow="Money" title="Trial balance" subtitle="Balance of every account that moved, by company and period." back={{ label: "Journals", href: "/money/journals" }} />
      <div className="mt-6 flex flex-wrap gap-4">
        <Field label="Company" htmlFor="tb-company">
          <Select
            value={companyId}
            onValueChange={(v) => {
              setCompanyId(v);
              setScope("");
            }}
          >
            <SelectTrigger id="tb-company" className="w-48">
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
        <Field label="Period" htmlFor="tb-period">
          <Select value={chosen} onValueChange={setScope}>
            <SelectTrigger id="tb-period" className="w-56">
              <SelectValue placeholder="No period" />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={`fy:${y}`}>
                  {`Fiscal year ${fiscalYearCode(y)} to date`}
                </SelectItem>
              ))}
              {mine.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.start.slice(0, 7)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="mt-6">
        {journals.isError ? (
          <ErrorState message="The journals could not be loaded." onRetry={() => void journals.refetch()} />
        ) : (
          <DataTable
            caption="Trial balance"
            data={lines}
            loading={journals.isPending || chartPending}
            emptyText="No account moved in this period."
            columns={[
              {
                id: "account",
                header: "Account",
                accessorFn: (r) => `${r.code} ${r.name}`,
                cell: ({ row: { original: r } }) => {
                  const label = `${r.code} ${r.name}${r.retired ? " (retired)" : ""}`;
                  const indent = r.child ? "pl-6 " : "";
                  return r.heading || !range ? (
                    <span className={r.child ? "pl-6" : r.heading ? "font-semibold" : undefined}>{label}</span>
                  ) : (
                    <Link href={`/money/journals/general-ledger?${new URLSearchParams({ company: range.companyId, account: r.code, from: range.from, to: range.to })}`} className={`${indent}text-primary-text underline`}>
                      {label}
                    </Link>
                  );
                },
              },
              { id: "opening", header: "Opening", accessorFn: (r) => r.opening, cell: ({ row: { original: r } }) => money(r.opening), meta: { numeric: true } },
              { id: "debit", header: "Debit", accessorFn: (r) => r.debit, cell: ({ row: { original: r } }) => money(r.debit), meta: { numeric: true } },
              { id: "credit", header: "Credit", accessorFn: (r) => r.credit, cell: ({ row: { original: r } }) => money(r.credit), meta: { numeric: true } },
              { id: "closing", header: "Closing", accessorFn: (r) => r.closing, cell: ({ row: { original: r } }) => money(r.closing), meta: { numeric: true } },
            ]}
          />
        )}
        {rows.length > 0 && (
          <p className="mt-3 text-sm font-semibold" data-testid="tb-totals">
            Total debit {money(totalDebit)} · Total credit {money(totalCredit)} · {totalDebit === totalCredit ? "Balanced" : "Out of balance"}
          </p>
        )}
      </div>
    </>
  );
}
