"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { storePnl, type ProfitAndLoss } from "@enzi/domain/finance/statements";
import { Button, Card, EmptyState, ErrorState, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, formatDateTime } from "@enzi/ui";
import { useState } from "react";

import { useMasters } from "../../buying/masters";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useChart, storeIdsOf } from "../chart/data";
import { fiscalYearCode, journalHooks, periodHooks } from "../data";

const ALL = { pageSize: 10_000 } as const;
/** Stores belong to the India book. */
const BOOK = "co-in";
const FYTD = "fytd";

/** Amounts stay in minor units (numbers); Margin % is text. */
const LINES: [string, (p: ProfitAndLoss) => number | string][] = [
  ["Revenue", (p) => p.revenue],
  ["Cost of goods sold", (p) => p.cogs],
  ["Gross margin", (p) => p.grossMargin],
  ["Margin %", (p) => (p.marginPct === null ? "–" : `${p.marginPct.toFixed(1)}%`)],
  ["Purchase price variance", (p) => p.ppv],
  ["Expenses", (p) => p.expenses],
  ["Exchange, net", (p) => p.fxNet],
  ["Other income", (p) => p.otherIncome],
  ["Result", (p) => p.result],
];

export function StorePnlReport() {
  const { location, locations: places, loading, company } = useMasters();
  const { chart, isPending: chartPending } = useChart();
  const journals = journalHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const [choice, setChoice] = useState(FYTD);
  if (journals.isError || periods.isError) return <ErrorState message="The journals could not be loaded." onRetry={() => void journals.refetch()} />;
  if (loading || chartPending ||journals.isPending || periods.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const mine = journals.data.items.filter((j) => j.companyId === BOOK);
  if (mine.length === 0) return <EmptyState title="Nothing posted yet" description="The store P&L appears once journals are posted." />;

  const today = localToday();
  const months = periods.data.items.filter((p) => p.companyId === BOOK).sort((a, b) => a.start.localeCompare(b.start));
  const i = months.findIndex((p) => p.start <= today && today <= p.end);
  const cur = i >= 0 ? months[i] : undefined;
  const first = cur ? months.find((p) => p.fiscalYear === cur.fiscalYear) : undefined;
  const month = months.find((p) => p.start === choice);
  const range = month ? { from: month.start, to: month.end } : first && cur ? { from: first.start, to: cur.end } : undefined;
  const periodText = month ? month.start.slice(0, 7) : cur ? `Fiscal year ${fiscalYearCode(cur.fiscalYear)} to date` : "No period";
  const postedUpTo = mine.map((j) => j.at).sort().pop();

  const stores = storeIdsOf(places);
  const cols = storePnl(mine, { companyId: BOOK, ...(range ?? { from: today, to: "0000-00-00" }) }, stores, chart);
  const heading = (key: string) => (key === "none" ? "Not by store (website, businesses, head office)" : key === "total" ? "Company total" : (location(key)?.name ?? key));
  const shown = (v: number | string) => (typeof v === "number" ? formatMinor(v, "INR") : v);
  const exported = (v: number | string) => (typeof v === "number" ? fromMinor(v, "INR") : v);

  const exportCsv = () =>
    downloadCsv(
      `IN-store-pnl-${periodText.replace(/\s+/g, "-")}.csv`,
      toCsv(["Line", ...cols.map((c) => heading(c.key))], LINES.map(([name, f]) => [name, ...cols.map((c) => exported(f(c.pnl)))])),
    );

  return (
    <Card className="flex flex-col gap-3 p-5" aria-label="Store profit and loss">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Store profit and loss (INR)</h2>
        <div className="flex items-center gap-3">
          <Select value={choice} onValueChange={setChoice}>
            <SelectTrigger aria-label="Period" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              {months.map((p) => <SelectItem key={p.start} value={p.start}>{p.start.slice(0, 7)}</SelectItem>)}
              <SelectItem value={FYTD}>Fiscal year to date</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={exportCsv}>Download CSV</Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {periodText} · {postedUpTo ? `Posted up to ${formatDateTime(postedUpTo)}` : "Nothing posted yet"}
      </p>
      <p className="text-sm text-muted-foreground">{company("co-sg")?.name ?? "The other book"} has no stores, so this report covers {company(BOOK)?.name ?? "the India book"} only.</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th scope="col">Line</th>
            {cols.map((c) => <th key={c.key} scope="col" className="text-right">{heading(c.key)}</th>)}
          </tr>
        </thead>
        <tbody>
          {LINES.map(([name, f]) => (
            <tr key={name}>
              <th scope="row" className="text-left font-normal">{name}</th>
              {cols.map((c) => <td key={c.key} className="text-right tabular-nums">{shown(f(c.pnl))}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
