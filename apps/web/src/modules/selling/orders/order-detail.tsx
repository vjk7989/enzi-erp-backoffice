"use client";

import { can } from "@enzi/domain/access";
import { skusOf } from "@enzi/domain/product/style";
import { orderStatus, waitingQty, WEB_LOCATION_ID, WEB_OWNER_ID, type OrderLine, type OrderStatus } from "@enzi/domain/sales/order";
import { sellable } from "@enzi/domain/stock/ledger";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  DetailPanel,
  EmptyState,
  Field,
  formatDate,
  formatDateTime,
  formatINR,
  HistoryTimeline,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Stepper,
  StatusPill,
  statusTone,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useMovements } from "@/src/modules/stock/ledger/data";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { ALL, creditHooks, customerHooks, pointsHooks } from "../customers/data";
import { MessagesPanel } from "../messages/messages-panel";
import { FulfilPanel } from "../shipments/fulfil-panel";
import { shipmentHooks } from "../shipments/data";
import { orderHooks, useOrderAction, type OrderOp } from "./data";
import { STATUS } from "./orders-list";

const STEPS = ["Paid", "Reserved", "Picked", "Packed", "Shipped", "Delivered"];
const CURRENT: Record<OrderStatus, number> = { paid: 0, waiting: 0, reserved: 1, picked: 2, packed: 3, "partly-shipped": 4, shipped: 4, delivered: 5, cancelled: 0 };
const METHOD = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet" } as const;
const LEDGER_KIND = { earn: "Points earned", redeem: "Points redeemed", reverse: "Points reversed", restore: "Points restored", issue: "Store credit issued", spend: "Store credit used" } as const;
const back = { label: "Selling · Orders", href: "/selling/orders" };

export function OrderDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: order, isLoading } = orderHooks.useOne(id);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: customer } = customerHooks.useOne(order?.customerId);
  const { data: movements } = useMovements();
  const { data: pts } = pointsHooks.useList({ filters: { ref: order?.number ?? "" }, ...ALL });
  const { data: cr } = creditHooks.useList({ filters: { ref: order?.number ?? "" }, ...ALL });
  const { data: ships } = shipmentHooks.useList({ filters: { orderId: id }, ...ALL });
  const act = useOrderAction();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [cancel, setCancel] = useState<Record<number, string>>({});
  const [size, setSize] = useState<Record<number, string>>({});

  if (isLoading || !styles || !movements || !ships) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!order) {
    return (
      <EmptyState
        title="We could not find this order."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to orders</Link>
          </Button>
        }
      />
    );
  }

  const o = order;
  const status = orderStatus(o, ships.items);
  const name = (sku: string) => skuLabel(sku, styles.items);
  const skus = styles.items.flatMap(skusOf);
  const mayChange = can(user, "order.change") && !["cancelled", "shipped", "delivered"].includes(status);
  const mayReserve = can(user, "order.fulfil") && status === "waiting";
  const mayFulfil = can(user, "order.fulfil") && status !== "cancelled";
  const total = o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);

  const run = async (op: OrderOp, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res = await act(o.id, op);
      if (!res.ok) {
        setError(res.error);
        toast(res.error);
        return;
      }
      setError("");
      setNote(res.note ?? "");
      setCancel({});
      setSize({});
      toast(res.note ? `${done} ${res.note}` : done);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const sizesFor = (l: OrderLine) => {
    const current = skus.find((k) => k.id === l.skuId);
    return skus.filter((k) => current && k.styleId === current.styleId && k.colour.code === current.colour.code && k.id !== l.skuId);
  };

  const columns: ComponentProps<typeof DataTable<OrderLine>>["columns"] = [
    { id: "item", header: "Item", accessorFn: (l) => name(l.skuId) },
    { accessorKey: "qty", header: "Ordered", meta: { numeric: true } },
    { accessorKey: "reservedQty", header: "Reserved", meta: { numeric: true } },
    { id: "waiting", header: "Waiting", meta: { numeric: true }, accessorFn: waitingQty },
    { accessorKey: "cancelledQty", header: "Cancelled", meta: { numeric: true } },
    { accessorKey: "shippedQty", header: "Shipped", meta: { numeric: true } },
    { id: "price", header: "Price", meta: { numeric: true }, accessorFn: (l) => l.unitPrice, cell: ({ row }) => formatINR(row.original.unitPrice) },
  ];

  const stockNote = (m: { at: string; qty: number }) => ({ at: m.at, text: `${m.qty > 0 ? "Stock set aside" : "Stock put back"}: ${Math.abs(m.qty)} ${Math.abs(m.qty) === 1 ? "piece" : "pieces"}` });
  const mine = movements.filter((m) => m.refId === o.id && m.state === "reserved");
  const byAt = [...mine.reduce((acc, m) => acc.set(`${m.at}|${Math.sign(m.qty)}`, { at: m.at, qty: (acc.get(`${m.at}|${Math.sign(m.qty)}`)?.qty ?? 0) + m.qty }), new Map<string, { at: string; qty: number }>()).values()];
  const history = [
    { at: o.payment.paidAt, text: `Paid ${formatINR(o.payment.amount)} by ${METHOD[o.payment.method]} (${o.payment.gatewayRef})` },
    ...byAt.map(stockNote),
    ...[...(pts?.items ?? []), ...(cr?.items ?? [])].map((e) => ({ at: e.at, text: `${LEDGER_KIND[e.kind]}: ${"points" in e ? `${e.points} points` : formatINR(e.amount)}${e.kind === "issue" ? " (client to confirm)" : ""}` })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((h) => ({ at: h.at.length > 10 ? formatDateTime(h.at) : formatDate(h.at), text: h.text }));

  const cancels = Object.entries(cancel).flatMap(([line, q]) => (Number(q) > 0 ? [{ line: Number(line), qty: Number(q) }] : []));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Order"
        title={o.number}
        subtitle={`${o.shipTo.name}, ${o.shipTo.city}`}
        back={back}
        actions={
          <>
            {can(user, "order.create") && (
              <Button asChild variant="outline">
                <Link href={`/selling/orders/new?copy=${encodeURIComponent(o.id)}`}>Copy order</Link>
              </Button>
            )}
            {mayReserve && (
              <Button loading={busy} onClick={() => run({ kind: "reserve" }, "Stock is set aside for the waiting lines.")}>
                Reserve waiting lines
              </Button>
            )}
          </>
        }
      />
      <div className="flex items-center gap-3">
        <StatusPill tone={statusTone(STATUS[status].state)}>{STATUS[status].label}</StatusPill>
        {status !== "cancelled" && <Stepper className="flex-1" steps={STEPS} current={CURRENT[status]} attention={status === "waiting"} aria-label="Progress" />}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm">
          {note}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={o.lines} columns={columns} caption={`${o.lines.length} ${o.lines.length === 1 ? "line" : "lines"} · ${formatINR(total)}`} />
          {mayFulfil && <FulfilPanel order={o} shipments={ships.items} movements={movements} label={name} />}
          {mayChange && (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Change the order</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {o.lines.map((l, i) => (
                  <div key={i} className="flex flex-wrap items-start gap-4">
                    <Field label={`Cancel pieces of ${name(l.skuId)}`} htmlFor={`ord-cancel-${i}`} className="w-48">
                      <Input id={`ord-cancel-${i}`} type="number" inputMode="numeric" min={0} value={cancel[i] ?? ""} onChange={(e) => setCancel({ ...cancel, [i]: e.target.value })} />
                    </Field>
                    <Field label={`New size for ${name(l.skuId)}`} htmlFor={`ord-size-${i}`} className="min-w-56 flex-1">
                      <Select value={size[i] ?? ""} onValueChange={(v) => setSize({ ...size, [i]: v })}>
                        <SelectTrigger id={`ord-size-${i}`}>
                          <SelectValue placeholder="Choose a size" />
                        </SelectTrigger>
                        <SelectContent>
                          {sizesFor(l).map((k) => (
                            <SelectItem key={k.id} value={k.id}>
                              {k.size} ({sellable(movements, k.id, WEB_LOCATION_ID, { channel: "online", ownerId: WEB_OWNER_ID })} sellable online)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-6"
                      disabled={busy || !size[i]}
                      onClick={() => run({ kind: "change-size", line: i, skuId: size[i] }, `${name(l.skuId)} is changed.`)}
                    >
                      Change size
                    </Button>
                  </div>
                ))}
                <p className="text-sm text-muted-foreground">Cancelled pieces are refunded as store credit (client to confirm).</p>
                <div>
                  <Button type="button" variant="outline" disabled={busy || cancels.length === 0} onClick={() => run({ kind: "cancel", cancels }, "The lines are cancelled.")}>
                    Cancel lines
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Payment"
            items={[
              { label: "Method", value: METHOD[o.payment.method] },
              { label: "Reference", value: o.payment.gatewayRef },
              { label: "Paid on", value: formatDateTime(o.payment.paidAt) },
              { label: "Amount paid", value: formatINR(o.payment.amount) },
              { label: "Store credit used", value: formatINR(o.payment.storeCredit) },
              { label: "Points used", value: String(o.payment.points) },
            ]}
          />
          <DetailPanel
            title="Customer"
            items={[
              {
                label: "Customer",
                value: (
                  <Link href={recordHref("customers", o.customerId)} className="text-primary-text underline">
                    {customer?.name ?? customer?.phone ?? o.shipTo.name}
                  </Link>
                ),
              },
              { label: "Ship to", value: `${o.shipTo.name}, ${o.shipTo.line}, ${o.shipTo.city} ${o.shipTo.pin}, ${o.shipTo.stateCode}` },
            ]}
          />
        </div>
      </div>
      <HistoryTimeline entries={history} />
      <MessagesPanel customerId={o.customerId} refId={o.id} />
    </div>
  );
}
