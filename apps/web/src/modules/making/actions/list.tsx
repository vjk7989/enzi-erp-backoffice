"use client";

import { localToday } from "@enzi/domain/dates";
import { ACTION_STATUSES, isLate, type CorrectiveAction } from "@enzi/domain/production/corrective-action";
import { Button, FilterChips, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useMemo, useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";

import { useMasters } from "../../buying/masters";
import { ALL } from "../../stock/styles/data";
import { STATUS_LABELS, STATUS_TONES, actionHooks } from "./data";

type Columns = ComponentProps<typeof ListScreen<CorrectiveAction>>["columns"];
const CHIPS = [{ value: "all", label: "Any status" }, ...ACTION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))];

export function ActionList() {
  const { can, users } = useSession();
  const m = useMasters();
  const q = actionHooks.useList(ALL);
  const [status, setStatus] = useState("all");
  const today = localToday();
  // The same array until the data or the chip changes: a new one sends the table back to page 1.
  const shown = useMemo(() => (q.data?.items ?? []).filter((a) => status === "all" || a.status === status).sort((a, b) => a.dueOn.localeCompare(b.dueOn)), [q.data, status]);

  const columns: Columns = [
    {
      id: "number",
      header: "Action",
      accessorFn: (a) => a.number,
      cell: ({ row: { original: a } }) => (
        <Link href={recordHref("actions", a.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {a.number}
        </Link>
      ),
    },
    { id: "supplier", header: "Supplier", accessorFn: (a) => m.supplierName(a.supplierId) },
    { accessorKey: "problem", header: "What is wrong" },
    { id: "owner", header: "Owner", accessorFn: (a) => users.find((u) => u.id === a.ownerId)?.name ?? a.ownerId },
    {
      id: "due",
      header: "Due",
      accessorFn: (a) => a.dueOn,
      cell: ({ row: { original: a } }) => (
        <span className="flex items-center gap-1.5">
          {formatDate(a.dueOn)}
          {isLate(a, today) ? <StatusPill tone="red">Late</StatusPill> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (a) => STATUS_LABELS[a.status],
      cell: ({ row: { original: a } }) => <StatusPill tone={STATUS_TONES[a.status]}>{STATUS_LABELS[a.status]}</StatusPill>,
    },
  ];

  return (
    <ListScreen
      eyebrow="Making"
      title="Corrective actions"
      subtitle="Supplier problems, who fixes each one, and the quality check that closes it."
      actions={
        can("inspection.manage") && (
          <Button asChild>
            <Link href="/making/actions/new">New action</Link>
          </Button>
        )
      }
      filters={<FilterChips aria-label="Status" options={CHIPS} value={status} onValueChange={setStatus} />}
      columns={columns}
      rows={shown}
      total={q.data?.items.length ?? 0}
      noun="actions"
      searchable
      loading={q.isPending}
      emptyText="No corrective action here."
      error={q.isError ? "The corrective actions could not be loaded." : undefined}
      onRetry={() => void q.refetch()}
    />
  );
}
