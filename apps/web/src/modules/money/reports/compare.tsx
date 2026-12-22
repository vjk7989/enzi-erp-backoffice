"use client";

import { localToday } from "@enzi/domain/dates";
import { comparePeriod, compareStatements, periodRange, type CompareBasis, type CompareCell, type CompareWith, type StatementComparison } from "@enzi/domain/finance/compare";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { Button, Card, ErrorState, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SimpleTable, Skeleton, formatDateTime } from "@enzi/ui";
import { useState } from "react";

import { useMasters } from "../../buying/masters";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useChart } from "../chart/data";
import { bookHooks, companyCode, journalHooks, periodHooks } from "../data";
import { COMPANY_IDS } from "../journals/shared";

const ALL = { pageSize: 10_000 } as const;

const PNL_LINES: [keyof StatementComparison["pnl"], string][] = [
  ["revenue", "Revenue"],
  ["cogs", "Cost of goods sold"],
  ["grossMargin", "Gross margin"],
  ["marginPct", "Margin %"],
  ["ppv", "Purchase price variance"],
  ["expenses", "Expenses"],
  ["fxNet", "Exchange, net"],
  ["otherIncome", "Other income"],
  ["result", "Result"],
];
const BS_LINES: [keyof StatementComparison["balanceSheet"], string][] = [
  ["assets", "Assets"],
  ["liabilities", "Liabilities"],
  ["equity", "Equity"],
  ["currentYearResult", "Current-year result"],
  ["difference", "Difference"],
];
const BASES: [CompareBasis, string][] = [["month", "Month"], ["quarter", "Quarter"], ["year", "Fiscal year"]];
const AGAINST: [CompareWith, string][] = [["previous", "Previous period"], ["last-year", "Same period last year"]];

const percent = (n: number | null) => (n === null ? "–" : `${n.toFixed(1)}%`);

function Filter({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (value: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-56">
          <SelectValue placeholder="No period" />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, text]) => (
            <SelectItem key={v} value={v}>{text}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function CompareReport() {
  const { company } = useMasters();
  const { chart, isPending: chartPending } = useChart();
  const journals = journalHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const [companyId, setCompanyId] = useState<string>(COMPANY_IDS[0]);
  const [basis, setBasis] = useState<CompareBasis>("month");
  const [picked, setPicked] = useState("");
  const [against, setAgainst] = useState<CompareWith>("previous");
  if (journals.isError || periods.isError) return <ErrorState message="The journals could not be loaded." onRetry={() => void journals.refetch()} />;
  if (chartPending || journals.isPending || periods.isPending || books.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const today = localToday();
  const mine = (periods.data?.items ?? []).filter((p) => p.companyId === companyId).sort((a, b) => a.start.localeCompare(b.start));
  const anchor = picked || (mine.find((p) => p.start <= today && today <= p.end)?.start ?? "");
  const cur = periodRange(mine, companyId, basis, anchor);
  const prev = comparePeriod(mine, companyId, basis, anchor, against);
  const statements = compareStatements(journals.data?.items ?? [], chart, companyId, cur, prev);
  const ccy = books.data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";
  const at = (journals.data?.items ?? []).filter((j) => j.companyId === companyId).map((j) => j.at).sort().pop();
  const curLabel = cur?.label ?? "No period";
  const prevLabel = prev?.label ?? "No period";

  const money = (n: number | null) => (n === null ? "–" : formatMinor(n, ccy));
  const shown = (key: string, line: string, c: CompareCell) => {
    const value = key === "marginPct" ? percent : money;
    return { line, current: value(c.current), previous: value(c.previous), change: value(c.change), changePct: percent(c.changePct) };
  };
  const columns = [
    { key: "line", header: "Line" },
    { key: "current", header: curLabel, align: "right" as const },
    { key: "previous", header: prevLabel, align: "right" as const },
    { key: "change", header: "Change", align: "right" as const },
    { key: "changePct", header: "Change %", align: "right" as const },
  ];

  const download = () => {
    if (!cur) return;
    const row = (statement: string, key: string, line: string, c: CompareCell, pctOfRevenue: number | null) => {
      const value = (n: number | null) => (n === null ? "" : key === "marginPct" ? n : fromMinor(n, ccy));
      return [statement, line, value(c.current), value(c.previous), value(c.change), c.changePct ?? "", pctOfRevenue ?? ""];
    };
    downloadCsv(
      `${companyCode(companyId)}-compare-${cur.from}-${cur.to}.csv`,
      toCsv(
        ["Statement", "Line", curLabel, prevLabel, "Change", "Change %", "% of revenue"],
        [
          ...PNL_LINES.map(([key, line]) => row("Profit and loss", key, line, statements.pnl[key], statements.pnl[key].pctOfRevenue)),
          ...BS_LINES.map(([key, line]) => row("Balance sheet", key, line, statements.balanceSheet[key], null)),
        ],
      ),
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-4">
        <Filter
          id="cmp-company"
          label="Company"
          value={companyId}
          options={COMPANY_IDS.map((c) => [c, company(c)?.name ?? companyCode(c)] as const)}
          onChange={(v) => {
            setCompanyId(v);
            setPicked("");
          }}
        />
        <Filter id="cmp-basis" label="Basis" value={basis} options={BASES} onChange={(v) => setBasis(v as CompareBasis)} />
        <Filter id="cmp-period" label="Period" value={anchor} options={mine.map((p) => [p.start, p.start.slice(0, 7)] as const)} onChange={setPicked} />
        <Filter id="cmp-against" label="Compare with" value={against} options={AGAINST} onChange={(v) => setAgainst(v as CompareWith)} />
        <Button variant="outline" disabled={!cur} onClick={download}>Download CSV</Button>
      </div>
      <Card className="flex flex-col gap-3 p-5" aria-label={`Compare periods ${companyCode(companyId)}`}>
        <h2 className="font-display text-lg font-semibold">{company(companyId)?.name ?? companyCode(companyId)} ({ccy})</h2>
        <p className="text-sm text-muted-foreground">{at ? `Posted up to ${formatDateTime(at)}` : "Nothing posted yet"}</p>
        <h3 className="font-semibold">Profit and loss</h3>
        <SimpleTable
          caption="Profit and loss"
          columns={[...columns, { key: "ofRevenue", header: "% of revenue", align: "right" }]}
          rows={PNL_LINES.map(([key, line]) => ({ ...shown(key, line, statements.pnl[key]), ofRevenue: percent(statements.pnl[key].pctOfRevenue) }))}
        />
        <h3 className="font-semibold">Balance sheet</h3>
        <SimpleTable caption="Balance sheet" columns={columns} rows={BS_LINES.map(([key, line]) => shown(key, line, statements.balanceSheet[key]))} />
      </Card>
    </div>
  );
}
