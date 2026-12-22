"use client";

import { localToday } from "@enzi/domain/dates";
import { cashFlow, type CashFlow } from "@enzi/domain/finance/cash-flow";
import { periodRange, type CompareBasis } from "@enzi/domain/finance/compare";
import { trialBalance } from "@enzi/domain/finance/journal";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { Button, Card, ErrorState, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SimpleTable, Skeleton, StatusPill } from "@enzi/ui";
import { useState } from "react";

import { useMasters } from "../../buying/masters";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useChart } from "../chart/data";
import { bookHooks, companyCode, journalHooks, periodHooks } from "../data";
import { COMPANY_IDS } from "../journals/shared";

const ALL = { pageSize: 10_000 } as const;

const SECTIONS: [string, [keyof CashFlow, string][]][] = [
  [
    "Operating",
    [
      ["result", "Result"],
      ["receivable", "Receivables"],
      ["inventory", "Inventory"],
      ["currentAsset", "Other current assets"],
      ["payable", "Payables"],
      ["tax", "Tax"],
      ["currentLiability", "Other current liabilities"],
      ["unclassified", "Unclassified"],
      ["operating", "Operating cash flow"],
    ],
  ],
  ["Investing", [["fixedAsset", "Fixed assets"], ["investing", "Investing cash flow"]]],
  ["Financing", [["longTermLiability", "Long-term liabilities"], ["equity", "Equity"], ["financing", "Financing cash flow"]]],
  ["Cash", [["net", "Net change"], ["openingCash", "Opening cash"], ["closingCash", "Closing cash"], ["difference", "Difference"]]],
];
const BASES: [CompareBasis, string][] = [["month", "Month"], ["quarter", "Quarter"], ["year", "Fiscal year"]];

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

export function CashFlowReport() {
  const { company } = useMasters();
  const { chart, isPending: chartPending } = useChart();
  const journals = journalHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const [companyId, setCompanyId] = useState<string>(COMPANY_IDS[0]);
  const [basis, setBasis] = useState<CompareBasis>("month");
  const [picked, setPicked] = useState("");
  if (journals.isError || periods.isError) return <ErrorState message="The journals could not be loaded." onRetry={() => void journals.refetch()} />;
  if (chartPending || journals.isPending || periods.isPending || books.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const today = localToday();
  const mine = (periods.data?.items ?? []).filter((p) => p.companyId === companyId).sort((a, b) => a.start.localeCompare(b.start));
  const anchor = picked || (mine.find((p) => p.start <= today && today <= p.end)?.start ?? "");
  const range = periodRange(mine, companyId, basis, anchor);
  const flow = range ? cashFlow(trialBalance(journals.data?.items ?? [], { companyId, from: range.from, to: range.to }, chart), chart) : null;
  const ccy = books.data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";

  const download = () => {
    if (!range || !flow) return;
    downloadCsv(
      `${companyCode(companyId)}-cash-flow-${range.from}-${range.to}.csv`,
      toCsv(
        ["Section", "Line", range.label],
        SECTIONS.flatMap(([section, lines]) => lines.map(([key, line]) => [section, line, fromMinor(flow[key], ccy)])),
      ),
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-4">
        <Filter
          id="cf-company"
          label="Company"
          value={companyId}
          options={COMPANY_IDS.map((c) => [c, company(c)?.name ?? companyCode(c)] as const)}
          onChange={(v) => {
            setCompanyId(v);
            setPicked("");
          }}
        />
        <Filter id="cf-basis" label="Basis" value={basis} options={BASES} onChange={(v) => setBasis(v as CompareBasis)} />
        <Filter id="cf-period" label="Period" value={anchor} options={mine.map((p) => [p.start, p.start.slice(0, 7)] as const)} onChange={setPicked} />
        <Button variant="outline" disabled={!range} onClick={download}>Download CSV</Button>
      </div>
      <Card className="flex flex-col gap-3 p-5" aria-label={`Cash flow ${companyCode(companyId)}`}>
        <h2 className="font-display text-lg font-semibold">{company(companyId)?.name ?? companyCode(companyId)} ({ccy})</h2>
        <p className="text-sm text-muted-foreground">{range?.label ?? "No period"}</p>
        {flow && flow.difference !== 0 ? <StatusPill tone="red" className="self-start">Does not tie</StatusPill> : null}
        <SimpleTable
          caption="Cash flow"
          columns={[
            { key: "section", header: "Section" },
            { key: "line", header: "Line" },
            { key: "amount", header: "Amount", align: "right" },
          ]}
          rows={SECTIONS.flatMap(([section, lines]) =>
            lines.map(([key, line], i) => ({ section: i === 0 ? section : "", line, amount: flow ? formatMinor(flow[key], ccy) : "–" })),
          )}
        />
      </Card>
    </div>
  );
}
