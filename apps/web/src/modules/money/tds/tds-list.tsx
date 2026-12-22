"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { TDS_SECTIONS, depositDue, quarterOf } from "@enzi/domain/finance/tds";
import { EmptyState, SelectFilter, formatDate, formatMoney } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { ListScreen } from "@/src/shell/list-screen";

import { useTdsRows } from "./data";

type Row = ReturnType<typeof useTdsRows>["rows"][number];

/** "07 Jan 2027": a due date can fall in the next year. */
const dueDate = (date: string) => `${date.slice(8)} ${formatDate(date).split(" ")[1]} ${date.slice(0, 4)}`;

/** The quarter labels, once each, newest first. */
const newestFirst = (quarters: ReturnType<typeof quarterOf>[]) => [...new Set([...quarters].sort((a, b) => b.fy.localeCompare(a.fy) || b.q - a.q).map((x) => x.label))];

const columns: ComponentProps<typeof ListScreen<Row>>["columns"] = [
  { id: "deductedOn", header: "Deducted on", accessorFn: (r) => r.tds.deductedOn, cell: ({ row }) => formatDate(row.original.tds.deductedOn) },
  {
    id: "document",
    header: "Document",
    accessorFn: (r) => r.number,
    cell: ({ row }) => (
      <Link href={row.original.href} className="font-mono font-semibold text-primary-text underline">
        {row.original.number}
      </Link>
    ),
  },
  { id: "deductee", header: "Deductee", accessorFn: (r) => r.deductee },
  { id: "pan", header: "PAN", accessorFn: (r) => r.pan ?? "—" },
  { id: "section", header: "Section", accessorFn: (r) => TDS_SECTIONS[r.tds.section].label },
  { id: "rate", header: "Rate", accessorFn: (r) => r.tds.pct, cell: ({ row }) => `${row.original.tds.pct} %`, meta: { numeric: true } },
  { id: "base", header: "Taxed base", accessorFn: (r) => r.tds.taxedBase, cell: ({ row }) => formatMoney(row.original.tds.taxedBase, "INR"), meta: { numeric: true } },
  { id: "tds", header: "TDS", accessorFn: (r) => r.tds.amount, cell: ({ row }) => formatMoney(row.original.tds.amount, "INR"), meta: { numeric: true } },
  { id: "posted", header: "Posted", accessorFn: (r) => (r.posted ? "Yes" : "No") },
  { id: "depositBy", header: "Deposit by", accessorFn: (r) => depositDue(r.tds.deductedOn), cell: ({ row }) => dueDate(depositDue(row.original.tds.deductedOn)) },
];

/** Money › TDS payable: every deduction of a quarter, with its deposit date. */
export function TdsList() {
  const { user } = useSession();
  const current = quarterOf(localToday());
  const [quarter, setQuarter] = useState(current.label);
  const { rows, quarters, isPending, isError, refetch } = useTdsRows(quarter);

  if (!canSee(user, "money")) return <AccessDenied area="Money" />;

  const total = rows.reduce((sum, r) => sum + r.tds.amount, 0);
  return (
    <ListScreen
      eyebrow="Money"
      title="TDS payable"
      subtitle="ENZI India deducts; Singapore pays the net (demo default, ENZI to confirm)."
      filters={<SelectFilter label="Quarter" allLabel="All quarters" options={newestFirst([...quarters, current])} value={quarter} onValueChange={setQuarter} className="h-8 w-60" />}
      rows={rows}
      total={rows.length}
      noun="deductions"
      caption={`${rows.length} ${rows.length === 1 ? "deduction" : "deductions"} · ${formatMoney(total, "INR")} TDS`}
      columns={columns}
      loading={isPending}
      error={isError ? "TDS could not be loaded." : undefined}
      onRetry={refetch}
      empty={
        <EmptyState
          title={`No TDS deducted in ${quarter === "all" ? "any quarter" : quarter}.`}
          description="TDS is worked out when an invoice or jobber bill of an Indian supplier with a TDS section is approved."
        />
      }
    />
  );
}
