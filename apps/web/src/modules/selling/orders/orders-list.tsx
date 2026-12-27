"use client";

import { orderStatus, type Order, type OrderStatus } from "@enzi/domain/sales/order";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { can } from "@enzi/domain/access";
import { Button, DataTable, FilterChips, formatDate, formatINR, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { shipmentHooks } from "../shipments/data";
import { ALL, orderHooks } from "./data";

export const STATUS: Record<OrderStatus, { label: string; state: string }> = {
  paid: { label: "Paid", state: "paid" },
  reserved: { label: "Reserved", state: "open" },
  waiting: { label: "Waiting for stock", state: "to resolve" },
  picked: { label: "Picked", state: "picking" },
  packed: { label: "Packed", state: "packed" },
  "partly-shipped": { label: "Partly shipped", state: "on the way" },
  shipped: { label: "Shipped", state: "on the way" },
  delivered: { label: "Delivered", state: "delivered" },
  cancelled: { label: "Cancelled", state: "rejected" },
};

const NOT_SHIPPED: readonly OrderStatus[] = ["paid", "reserved", "waiting", "picked", "packed"];
const CLOSED: readonly OrderStatus[] = ["delivered", "cancelled"];

const CHIPS = [
  { value: "open", label: "Open" },
  { value: "not-shipped", label: "Not yet shipped" },
  { value: "waiting", label: "Waiting for stock" },
  { value: "partly-shipped", label: "Partly shipped" },
  { value: "failed", label: "Failed delivery" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

const FAILED = ["undelivered", "rto-in-transit", "rto-received", "lost"];

const matches = (chip: string, s: OrderStatus, shipments: readonly Shipment[]) =>
  chip === "all" ||
  (chip === "open" && !CLOSED.includes(s)) ||
  (chip === "not-shipped" && NOT_SHIPPED.includes(s)) ||
  (chip === "failed" && shipments.some((x) => FAILED.includes(x.status))) ||
  chip === s;

const value = (o: Order) => o.lines.reduce((s, l) => s + (l.qty - l.cancelledQty) * l.unitPrice, 0);

export function OrderList() {
  const { user } = useSession();
  const params = useSearchParams();
  const customer = params.get("customer") ?? "";
  const asked = params.get("chip");
  const { data, isPending } = orderHooks.useList(ALL);
  const { data: shipped } = shipmentHooks.useList(ALL);
  const [chip, setChip] = useState(CHIPS.some((c) => c.value === asked) ? (asked as string) : "open");

  const shipmentsOf = (o: Order) => (shipped?.items ?? []).filter((s) => s.orderId === o.id);

  const all = (data?.items ?? []).filter((o) => !customer || o.customerId === customer);
  const rows = all.filter((o) => matches(chip, orderStatus(o, shipmentsOf(o)), shipmentsOf(o))).sort((a, b) => b.number.localeCompare(a.number));

  const columns: ComponentProps<typeof DataTable<Order>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={`/selling/orders/view?id=${encodeURIComponent(row.original.id)}`} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "date", header: "Date", accessorFn: (o) => o.payment.paidAt.slice(0, 10), cell: ({ getValue }) => formatDate(getValue<string>()) },
    {
      id: "customer",
      header: "Customer",
      accessorFn: (o) => `${o.shipTo.name} ${o.shipTo.phone ?? ""}`,
      cell: ({ row }) => (
        <span>
          {row.original.shipTo.name}
          <span className="block text-[12px] text-muted-foreground">{row.original.shipTo.phone}</span>
        </span>
      ),
    },
    { id: "place", header: "City / state", accessorFn: (o) => `${o.shipTo.city}, ${o.shipTo.stateCode}` },
    { id: "items", header: "Items", meta: { numeric: true }, accessorFn: (o) => o.lines.reduce((s, l) => s + l.qty - l.cancelledQty, 0) },
    { id: "value", header: "Value", meta: { numeric: true }, accessorFn: value, cell: ({ getValue }) => formatINR(getValue<number>()) },
    {
      id: "status",
      header: "Status",
      accessorFn: (o) => STATUS[orderStatus(o, shipmentsOf(o))].label,
      cell: ({ getValue, row }) => <StatusPill tone={statusTone(STATUS[orderStatus(row.original, shipmentsOf(row.original))].state)}>{getValue<string>()}</StatusPill>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Orders" subtitle="Paid web orders and the stock set aside for them."
        actions={
          can(user, "order.create") && (
            <Button asChild>
              <Link href="/selling/orders/new">Record a paid web order (demo)</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Status" options={CHIPS} value={chip} onValueChange={setChip} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} orders`} searchable loading={isPending} emptyText="No order matches this filter." />
    </div>
  );
}
