"use client";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { Button, DataTable, EmptyState, FilterChips, StatusPill, formatDate, formatQty } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { useMasters } from "../masters";
import type { Columns } from "../purchase-orders/ui";
import { receiptHooks } from "./data";
import { canPostReceipt, type Receipt } from "@enzi/domain/procurement/receipt";
import { ReceiptStatusPill } from "./ui";
import { recordHref } from "@/src/shell/links";

const GROUPS = [
  { value: "all", label: "All" },
  { value: "draft", label: "Waiting to be posted" },
  { value: "posted", label: "Posted" },
] as const;

export function ReceiptList() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const m = useMasters();
  const { data, isLoading } = receiptHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);

  const group = params.get("status") ?? "all";
  const all = data?.items ?? [];
  const poOf = (id: string) => pos?.items.find((p) => p.id === id);
  const rows = all.filter((r) => group === "all" || r.status === group).sort((a, b) => b.number.localeCompare(a.number));
  const waiting = all.filter((r) => r.status === "draft").length;

  const setGroup = (value: string) =>
    router.replace(value === "all" ? "/buying/receipts" : `/buying/receipts?status=${value}`);

  const columns: Columns<Receipt> = [
    {
      id: "number",
      header: "Receipt",
      accessorFn: (r) => r.number,
      cell: ({ row }) => <span className="font-mono text-[13px] font-semibold">{row.original.number}</span>,
    },
    {
      id: "order",
      header: "Order",
      accessorFn: (r) => poOf(r.poId)?.number ?? "—",
      cell: ({ row }) => <span className="font-mono text-[13px]">{poOf(row.original.poId)?.number ?? "—"}</span>,
    },
    {
      id: "supplier",
      header: "Supplier",
      accessorFn: (r) => m.supplier(poOf(r.poId)?.supplierId ?? "")?.name ?? "—",
    },
    { id: "where", header: "Received at", accessorFn: (r) => m.location(r.locationId)?.name ?? "—" },
    { id: "date", header: "Date", accessorFn: (r) => r.receivedOn, cell: ({ getValue }) => formatDate(getValue<string>()) },
    {
      id: "qty",
      header: "Quantity",
      accessorFn: (r) => r.lines.reduce((s, l) => s + l.qty, 0),
      cell: ({ row }) => row.original.lines.map((l) => formatQty(l.qty, l.uom)).join(" · "),
      meta: { numeric: true },
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (r) => r.status,
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5">
          <ReceiptStatusPill status={row.original.status} />
          {row.original.status === "posted" && row.original.lines.some((l) => l.qc === "held") ? <StatusPill tone="amber">Held</StatusPill> : null}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={isLoading ? "Receipts" : waiting > 0 ? `${waiting} ${waiting === 1 ? "delivery is" : "deliveries are"} waiting to be posted` : "Every delivery is posted"}
        subtitle="What arrived, where, and against which order."
        actions={
          canPostReceipt(user) ? (
            <Button asChild>
              <Link href="/buying/receipts/new">
                <Plus aria-hidden /> Record a delivery
              </Link>
            </Button>
          ) : undefined
        }
      />
      <FilterChips
        aria-label="Show receipts"
        value={group}
        onValueChange={setGroup}
        options={GROUPS.map((g) => ({
          value: g.value,
          label: `${g.label} ${all.filter((r) => g.value === "all" || r.status === g.value).length}`,
        }))}
      />
      {!isLoading && all.length === 0 ? (
        <EmptyState title="No deliveries recorded yet." description="Record one from a purchase order when the goods arrive." />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          loading={isLoading}
          caption={`${rows.length} of ${all.length} receipts, newest number first`}
          emptyText="No receipts in this group."
          onRowClick={(r) => router.push(recordHref("receipts", r.id))}
        />
      )}
    </div>
  );
}
