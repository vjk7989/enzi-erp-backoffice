"use client";

import { PageHeader } from "@/src/shell/page-header";
import { useSession } from "@/src/data/session";
import { Button, DataTable, EmptyState, FilterChips, Input, StatusPill, formatDate, formatINR } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { localToday } from "@enzi/domain/dates";
import { ALL_ROWS, poHooks } from "./data";
import { PO_STATUSES, PO_STATUS_LABELS, type PoStatus, isJobWork, isService, isLate, lineRemaining, poTotals, receivedPct, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { useMasters } from "../masters";
import { FilterSelect, PoStatusPill, type Columns } from "./ui";
import { recordHref } from "@/src/shell/links";

export const GROUPS = [
  { value: "open", label: "Open" },
  { value: "late", label: "Late" },
  { value: "awaiting", label: "Awaiting receipt" },
  { value: "approval", label: "Waiting for approval" },
  { value: "draft", label: "Draft" },
  { value: "closed", label: "Closed" },
  { value: "work-orders", label: "Work orders" },
  { value: "all", label: "All" },
] as const;
type Group = (typeof GROUPS)[number]["value"];

const OPEN = ["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"];
const AWAITING = ["confirmed", "in-production", "shipped", "partly-received"];

export function inGroup(po: PurchaseOrder, group: string, today: string): boolean {
  switch (group as Group) {
    case "open":
      return OPEN.includes(po.status);
    case "late":
      return isLate(po, today);
    case "awaiting":
      return AWAITING.includes(po.status);
    case "approval":
      return po.status === "pending-approval";
    case "draft":
      return po.status === "draft";
    case "closed":
      return ["received", "closed", "cancelled"].includes(po.status);
    case "work-orders":
      return isJobWork(po);
    default:
      return true;
  }
}

/** The earliest due date among lines still to come; the latest one when everything is in. */
const nextDue = (po: PurchaseOrder) => {
  const open = po.lines.filter((l) => lineRemaining(l) > 0).map((l) => l.dueDate);
  const all = po.lines.map((l) => l.dueDate);
  return (open.length ? open : all).sort()[open.length ? 0 : all.length - 1];
};

export function PurchaseOrderList() {
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useSession();
  const m = useMasters();
  const { data, isLoading } = poHooks.useList(ALL_ROWS);
  const today = localToday();

  // ?status=sent,confirmed shows exactly those statuses and takes the place of the group chips.
  const statuses = (params.get("status") ?? "").split(",").filter((x): x is PoStatus => (PO_STATUSES as readonly string[]).includes(x));
  const wanted = params.get("group");
  const group = statuses.length > 0 ? "" : GROUPS.some((g) => g.value === wanted) ? wanted! : "open";
  const supplier = params.get("supplier") ?? "";
  const company = params.get("company") ?? "";
  const currency = params.get("currency") ?? "";
  const q = params.get("q") ?? "";

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (key === "group") next.delete("status");
    if (!value || (key === "group" && value === "open")) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    router.replace(qs ? `/buying/purchase-orders?${qs}` : "/buying/purchase-orders");
  };

  const all = data?.items ?? [];
  const supplierName = (id: string) => m.supplier(id)?.name ?? "—";
  const needle = q.trim().toLowerCase();
  const matches = (po: PurchaseOrder) =>
    (!supplier || po.supplierId === supplier) &&
    (!company || po.companyId === company) &&
    (!currency || po.currency === currency) &&
    (!needle || [po.number, po.purpose, supplierName(po.supplierId)].some((t) => t.toLowerCase().includes(needle)));
  const scoped = all.filter(matches);
  const rows = scoped.filter((po) => (statuses.length > 0 ? statuses.includes(po.status) : inGroup(po, group, today))).sort((a, b) => b.number.localeCompare(a.number));

  const openCount = all.filter((po) => inGroup(po, "open", today)).length;
  const lateCount = all.filter((po) => isLate(po, today)).length;

  const columns: Columns<PurchaseOrder> = [
    {
      id: "number",
      header: "Order",
      accessorFn: (po) => po.number,
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5">
          <span className="font-mono text-[13px] font-semibold">{row.original.number}</span>
          {isJobWork(row.original) ? <StatusPill tone="neutral">Work order</StatusPill> : null}
          {isService(row.original) ? <StatusPill tone="neutral">Service</StatusPill> : null}
        </span>
      ),
    },
    { id: "supplier", header: "Supplier", accessorFn: (po) => supplierName(po.supplierId) },
    { id: "for", header: "For", accessorFn: (po) => po.purpose },
    {
      id: "value",
      header: "Value",
      accessorFn: (po) => poTotals(po).totalInr,
      cell: ({ getValue }) => formatINR(getValue<number>()),
      meta: { numeric: true },
    },
    {
      id: "due",
      header: "Due",
      accessorFn: (po) => nextDue(po),
      cell: ({ getValue }) => formatDate(getValue<string>()),
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (po) => po.status,
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5">
          <PoStatusPill status={row.original.status} kind={row.original.kind} />
          {isLate(row.original, today) ? <StatusPill tone="red">Late</StatusPill> : null}
        </span>
      ),
    },
    {
      id: "received",
      header: "Received",
      accessorFn: (po) => receivedPct(po),
      cell: ({ getValue }) => `${getValue<number>()}%`,
      meta: { numeric: true },
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={isLoading ? "Purchase orders" : `${openCount} orders are open, ${lateCount} ${lateCount === 1 ? "is" : "are"} late`}
        subtitle="Every order we have placed with a mill, factory or trims supplier."
        actions={
          can("po.raise") ? (
            <>
              <Button variant="outline" asChild>
                <Link href="/buying/purchase-orders/new?kind=job-work">
                  <Plus aria-hidden /> New work order
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/buying/purchase-orders/new?kind=service">
                  <Plus aria-hidden /> New service order
                </Link>
              </Button>
              <Button asChild>
                <Link href="/buying/purchase-orders/new">
                  <Plus aria-hidden /> New purchase order
                </Link>
              </Button>
            </>
          ) : undefined
        }
      />
      <FilterChips
        aria-label="Show orders"
        value={group}
        onValueChange={(v) => set("group", v)}
        options={GROUPS.map((g) => ({
          value: g.value,
          label: `${g.label} ${scoped.filter((po) => inGroup(po, g.value, today)).length}`,
        }))}
      />
      {statuses.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Showing only orders that are {statuses.map((x) => PO_STATUS_LABELS[x].toLowerCase()).join(" or ")}.{" "}
          <Link href="/buying/purchase-orders" className="text-primary-text underline">
            Show the open orders
          </Link>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Search purchase orders"
          placeholder="Search by number, supplier or what it is for"
          defaultValue={q}
          onChange={(e) => set("q", e.target.value)}
          className="h-8 max-w-xs"
        />
        <FilterSelect
          label="Supplier"
          allLabel="All suppliers"
          value={supplier}
          options={m.suppliers.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(v) => set("supplier", v)}
        />
        <FilterSelect
          label="Buying company"
          allLabel="Both companies"
          value={company}
          options={m.companies.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(v) => set("company", v)}
        />
        <FilterSelect
          label="Currency"
          allLabel="All currencies"
          value={currency}
          options={[...new Set(all.map((po) => po.currency))].sort().map((c) => ({ value: c, label: c }))}
          onChange={(v) => set("currency", v)}
        />
      </div>
      {!isLoading && all.length === 0 ? (
        <EmptyState title="No purchase orders yet." description="Raise the first one when a supplier is chosen." />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          loading={isLoading}
          caption={`${rows.length} of ${all.length} orders, newest number first`}
          emptyText="No orders match. Try another group or clear a filter."
          onRowClick={(po) => router.push(recordHref("purchase-orders", po.id))}
          highlightRow={(po) => isLate(po, today)}
        />
      )}
    </div>
  );
}
