"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { PageHeader } from "@/src/shell/page-header";

import { BalanceSheetReport } from "./balance-sheet";
import { CashFlowReport } from "./cash-flow";
import { CompareReport } from "./compare";
import { GstSummaryReport } from "./gst-summary";
import { LiabilitiesReport } from "./liabilities";
import { MarginReport } from "./margin";
import { PnlReport } from "./pnl";
import { StorePnlReport } from "./store-pnl";

const REPORTS = [
  { id: "pnl", label: "Profit and loss" },
  { id: "store-pnl", label: "Store P&L" },
  { id: "margin", label: "Margin" },
  { id: "balance-sheet", label: "Balance sheet" },
  { id: "liabilities", label: "Liabilities and export" },
  { id: "compare", label: "Compare periods" },
  { id: "cash-flow", label: "Cash flow" },
  { id: "gst", label: "GST summary" },
] as const;

export function MoneyReports() {
  const param = useSearchParams().get("report");
  const report = REPORTS.find((r) => r.id === param) ?? REPORTS[0];
  return (
    <>
      <PageHeader eyebrow="Money" title="Reports" subtitle="Profit and loss and the balance sheet for each book, from posted journals." />
      <nav aria-label="Report" className="mt-6 flex gap-4 text-sm">
        {REPORTS.map((r) => (
          <Link key={r.id} href={`/money/reports?report=${r.id}`} aria-current={r.id === report.id ? "page" : undefined} className={r.id === report.id ? "font-semibold underline" : "text-primary-text underline"}>
            {r.label}
          </Link>
        ))}
      </nav>
      <div className="mt-6">{report.id === "pnl" ? <PnlReport /> : report.id === "store-pnl" ? <StorePnlReport /> : report.id === "margin" ? <MarginReport /> : report.id === "balance-sheet" ? <BalanceSheetReport /> : report.id === "compare" ? <CompareReport /> : report.id === "cash-flow" ? <CashFlowReport /> : report.id === "gst" ? <GstSummaryReport /> : <LiabilitiesReport />}</div>
    </>
  );
}
