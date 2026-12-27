"use client";

import { can } from "@enzi/domain/access";
import { businessOrderStatus, type BusinessOrder } from "@enzi/domain/sales/business-order";
import { Button, DataTable, FilterChips, formatDate, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";
import { businessHooks } from "../business-customers/data";
import { ALL, businessOrderHooks } from "./data";
import { money2 } from "../tax-invoices/format";

const STATUS = {
  open: { label: "Open", state: "open" },
  "part-delivered": { label: "Part delivered", state: "on the way" },
  delivered: { label: "Delivered", state: "delivered" },
  cancelled: { label: "Cancelled", state: "rejected" },
} as const;

export const StatusOf = ({ order }: { order: BusinessOrder }) => {
  const s = STATUS[businessOrderStatus(order)];
  return <StatusPill tone={statusTone(s.state)}>{s.label}</StatusPill>;
};

/** Value without GST of what was not cancelled. */
export const orderValue = (o: BusinessOrder) => o.lines.reduce((s, l) => s + Math.round(l.unitPrice * 100) * (l.qty - l.cancelledQty), 0) / 100;

const CHIPS = [
  { value: "open", label: "Open" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

/** The orders of one business customer, for their page. */
export function OrdersOf({ customerId }: { customerId: string }) {
  const { data } = businessOrderHooks.useList(ALL);
  const orders = (data?.items ?? []).filter((o) => o.customerId === customerId).sort((a, b) => b.number.localeCompare(a.number));
  return (
    <section className="flex flex-col gap-2" aria-label="Orders">
      <h2 className="font-display text-base font-semibold">Orders</h2>
      {orders.length === 0 && <p className="text-sm text-muted-foreground">No orders yet.</p>}
      <ul className="flex flex-col gap-2 text-sm">
        {orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-3">
            <Link href={recordHref("business-orders", o.id)} className="font-mono font-semibold text-primary-text underline">
              {o.number}
            </Link>
            <span>{formatDate(o.createdAt)}</span>
            <span data-numeric>{money2(orderValue(o))} without GST</span>
            <StatusOf order={o} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BusinessOrderList() {
  const { user } = useSession();
  const { data, isPending } = businessOrderHooks.useList(ALL);
  const { data: customers } = businessHooks.useList(ALL);
  const [chip, setChip] = useState("open");
  const all = data?.items ?? [];
  const rows = all
    .filter((o) => {
      const s = businessOrderStatus(o);
      return chip === "all" || (chip === "open" ? s === "open" || s === "part-delivered" : s === chip);
    })
    .sort((a, b) => b.number.localeCompare(a.number));
  const nameOf = (id: string) => customers?.items.find((c) => c.id === id)?.name ?? "–";

  const columns: ComponentProps<typeof DataTable<BusinessOrder>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={recordHref("business-orders", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "date", header: "Date", accessorFn: (o) => o.createdAt, cell: ({ row }) => formatDate(row.original.createdAt) },
    { id: "customer", header: "Customer", accessorFn: (o) => nameOf(o.customerId) },
    { id: "po", header: "Their order number", accessorFn: (o) => o.poRef ?? "–" },
    { id: "items", header: "Pieces", meta: { numeric: true }, accessorFn: (o) => o.lines.reduce((s, l) => s + l.qty - l.cancelledQty, 0) },
    { id: "value", header: "Value without GST", meta: { numeric: true }, accessorFn: orderValue, cell: ({ row }) => money2(orderValue(row.original)) },
    { id: "status", header: "Status", accessorFn: (o) => STATUS[businessOrderStatus(o)].label, cell: ({ row }) => <StatusOf order={row.original} /> },
  ];

  return (
    <ListScreen
      eyebrow="Selling"
      title="Business orders"
      subtitle="Orders from businesses and the stock set aside for them."
      actions={
        can(user, "order.create") && (
          <Button asChild>
            <Link href="/selling/business-orders/new">New business order</Link>
          </Button>
        )
      }
      filters={<FilterChips aria-label="Status" options={CHIPS} value={chip} onValueChange={setChip} />}
      rows={rows}
      total={all.length}
      noun="business orders"
      columns={columns}
      searchable
      loading={isPending}
      emptyText="No business order matches."
    />
  );
}
