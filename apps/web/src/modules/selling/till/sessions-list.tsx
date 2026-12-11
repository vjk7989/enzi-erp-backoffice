"use client";

import type { SessionRow } from "./data";
import { DataTable, FilterChips, formatDateTime, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { useSession, type SessionUser } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref } from "@/src/shell/links";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { ALL, hasDifference, sessionHooks } from "./data";
import { STATUS } from "./session-view";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const CHIPS = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Waiting for review" },
  { value: "difference", label: "Difference" },
  { value: "reviewed", label: "Reviewed" },
  { value: "all", label: "All" },
];
/** A store user sees only their own store's sessions; everyone else sees all. */
export const sessionsVisibleTo = (user: SessionUser, items: readonly SessionRow[]) => items.filter((s) => user.role !== "store" || s.storeId === user.locationId);
export const sessionMatches = (chip: string, s: SessionRow) =>
  chip === "all" || (chip === "difference" ? hasDifference(s) : chip === s.status);

export function SessionsList() {
  const { user } = useSession();
  const { data, isPending } = sessionHooks.useList(ALL);
  const { data: places } = locationHooks.useList(ALL);
  const asked = useSearchParams().get("chip");
  const [chip, setChip] = useState(CHIPS.some((c) => c.value === asked) ? (asked as string) : "closed");

  const all = sessionsVisibleTo(user, data?.items ?? []);
  const rows = all.filter((s) => sessionMatches(chip, s)).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const name = (id: string) => places?.items.find((l) => l.id === id)?.name ?? id;
  const cashDiff = (s: SessionRow) => (s.counted && s.expected ? Math.round((s.counted.cash - s.expected.cash) * 100) / 100 : undefined);

  const columns: ComponentProps<typeof DataTable<SessionRow>>["columns"] = [
    {
      id: "store",
      header: "Store",
      accessorFn: (s) => name(s.storeId),
      cell: ({ row, getValue }) => (
        <Link href={recordHref("till-sessions", row.original.id)} className="font-semibold text-primary-text underline">
          {getValue<string>()}
        </Link>
      ),
    },
    { id: "opened", header: "Opened", accessorFn: (s) => s.openedAt, cell: ({ getValue }) => formatDateTime(getValue<string>()) },
    { id: "closed", header: "Closed", accessorFn: (s) => s.closedAt ?? "", cell: ({ getValue }) => (getValue<string>() ? formatDateTime(getValue<string>()) : "-") },
    { id: "float", header: "Float", meta: { numeric: true }, accessorFn: (s) => s.float, cell: ({ getValue }) => money(getValue<number>()) },
    { id: "expected", header: "Expected cash", meta: { numeric: true }, accessorFn: (s) => s.expected?.cash ?? "", cell: ({ row }) => (row.original.expected ? money(row.original.expected.cash) : "-") },
    { id: "counted", header: "Counted cash", meta: { numeric: true }, accessorFn: (s) => s.counted?.cash ?? "", cell: ({ row }) => (row.original.counted ? money(row.original.counted.cash) : "-") },
    { id: "difference", header: "Difference", meta: { numeric: true }, accessorFn: (s) => cashDiff(s) ?? "", cell: ({ row }) => { const d = cashDiff(row.original); return d === undefined ? "-" : money(d); } },
    {
      id: "status",
      header: "Status",
      accessorFn: (s) => STATUS[s.status][0],
      cell: ({ getValue, row }) => <StatusPill tone={statusTone(STATUS[row.original.status][1])}>{getValue<string>()}</StatusPill>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Till sessions" subtitle="Each day's till, from opening float to the finance review." />
      <FilterChips aria-label="Status" options={CHIPS} value={chip} onValueChange={setChip} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} till sessions`} loading={isPending} emptyText="No till session matches this filter." />
    </div>
  );
}
