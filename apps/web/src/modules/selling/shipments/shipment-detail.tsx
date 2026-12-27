"use client";

import { can } from "@enzi/domain/access";
import { daysWithoutNews, type ShipmentLine } from "@enzi/domain/sales/shipment";
import { Button, DataTable, DetailPanel, EmptyState, Field, formatDate, formatDateTime, HistoryTimeline, Input, Skeleton, StatusPill, statusTone, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { localToday } from "@enzi/domain/dates";
import { useSession } from "@/src/data/session";
import { packingSlipHref, recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { useReturnAction, type ReturnOp } from "../customer-returns/actions";
import { customerReturnHooks } from "../customer-returns/data";
import { ClaimCard } from "../../money/claims/claim-card";
import { MessagesPanel } from "../messages/messages-panel";
import { ALL, orderHooks, type Outcome } from "../orders/data";
import { useTaxInvoice } from "../tax-invoices/data";
import { shipmentHooks, useShipmentAction, type ShipmentOp } from "./data";
import { SHIPMENT_STATUS } from "./shipments-list";
import { policy } from "@enzi/domain/policy";

const back = { label: "Selling · Shipments", href: "/selling/shipments" };

export function ShipmentDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: shipment, isLoading } = shipmentHooks.useOne(id);
  const { data: order } = orderHooks.useOne(shipment?.orderId);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: invoice } = useTaxInvoice(shipment?.invoiceId);
  const act = useShipmentAction();
  const lose = useReturnAction();
  const { data: returns } = customerReturnHooks.useList(ALL);
  const [lostReason, setLostReason] = useState("");
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");

  if (isLoading || !styles) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!shipment) {
    return (
      <EmptyState
        title="We could not find this shipment."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to shipments</Link>
          </Button>
        }
      />
    );
  }

  const s = shipment;
  const meta = SHIPMENT_STATUS[s.status];
  const may = can(user, "shipment.update");
  const attempt = s.attempts.length + 1;
  const lostReturn = s.status === "lost" ? returns?.items.find((r) => r.shipmentId === s.id) : undefined;

  const run = async (op: ShipmentOp | Extract<ReturnOp, { kind: "lost" }>, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res: Outcome = await (op.kind === "lost" ? lose(op) : act(op));
      if (!res.ok) {
        setError(res.error);
        toast(res.error);
        return;
      }
      setError("");
      setReason("");
      toast(done);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const columns: ComponentProps<typeof DataTable<ShipmentLine>>["columns"] = [
    { id: "item", header: "Item", accessorFn: (l) => skuLabel(l.skuId, styles.items) },
    { accessorKey: "qty", header: "Pieces", meta: { numeric: true } },
  ];
  const history = [...s.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: `${h.text} (${h.by})` }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Shipment" title={s.number} subtitle={order ? `${order.number} · ${order.shipTo.name}, ${order.shipTo.city}` : undefined} back={back} />
      <div className="flex items-center gap-3">
        <StatusPill tone={statusTone(meta.state)}>{meta.label}</StatusPill>
        {s.attempts.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {s.attempts.length} of {policy("selling.deliveryAttempts")} delivery attempts failed
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={s.lines} columns={columns} caption={`${s.lines.length} ${s.lines.length === 1 ? "line" : "lines"}`} />
          {may && (s.status === "shipped" || s.status === "undelivered") && (
            <div>
              <Button loading={busy} onClick={() => run({ kind: "out", id: s.id }, "Out for delivery.")}>
                Out for delivery
              </Button>
            </div>
          )}
          {may && s.status === "out-for-delivery" && (
            <div className="flex flex-wrap items-end gap-4">
              <Button loading={busy} onClick={() => run({ kind: "delivered", id: s.id }, "Delivered.")}>
                Delivered
              </Button>
              <Field label="Reason it was not delivered" htmlFor="shp-reason" className="min-w-64 flex-1">
                <Input id="shp-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <Button variant="outline" disabled={busy} onClick={() => run({ kind: "undelivered", id: s.id, reason }, `Attempt ${attempt} noted.`)}>
                Not delivered (attempt {attempt} of {policy("selling.deliveryAttempts")})
              </Button>
              {attempt >= policy("selling.deliveryAttempts") && <p className="w-full text-sm text-muted-foreground">This is the last attempt: the parcel then goes back to us (RTO).</p>}
            </div>
          )}
          {s.status === "rto-in-transit" && <p className="text-sm text-muted-foreground">{["", "One attempt", "Two attempts", "Three attempts"][s.attempts.length] ?? `${s.attempts.length} attempts`} failed. The parcel is on its way back.</p>}
          {may && daysWithoutNews(s, localToday()) !== undefined && (
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Why the parcel is lost" htmlFor="shp-lost" className="min-w-64 flex-1">
                <Input id="shp-lost" value={lostReason} onChange={(e) => setLostReason(e.target.value)} />
              </Field>
              <Button variant="outline" disabled={busy} onClick={() => run({ kind: "lost", shipmentId: s.id, reason: lostReason }, "Marked as lost. The customer can now be refunded.")}>
                Mark as lost
              </Button>
            </div>
          )}
          {lostReturn && (
            <p className="text-sm">
              Lost by the courier.{" "}
              <Link href={recordHref("customer-returns", lostReturn.id)} className="text-primary-text underline">
                Open the return to refund the customer
              </Link>
            </p>
          )}
          {s.status === "lost" && (
            <ClaimCard
              source={{ type: "parcel", id: s.id }}
              suggestion={{ companyId: "co-in", currency: "INR", against: s.carrier ?? "", about: `Parcel ${s.number} lost by the courier.`, value: invoice?.totals.total ?? 0 }}
            />
          )}
          {s.status !== "pick" && s.status !== "picked" && (
            <div>
              <Button asChild variant="outline">
                <Link href={packingSlipHref(s.id)}>Print packing slip</Link>
              </Button>
            </div>
          )}
          {s.status === "delivered" && (
            <div>
              <Button asChild variant="outline">
                <Link href={`/selling/customer-returns/new?order=${encodeURIComponent(s.orderId)}`}>Start a return</Link>
              </Button>
            </div>
          )}
        </div>
        <DetailPanel
          title="Shipment"
          items={[
            {
              label: "Order",
              value: order ? (
                <Link href={recordHref("orders", order.id)} className="text-primary-text underline">
                  {order.number}
                </Link>
              ) : (
                "—"
              ),
            },
            { label: "Ship to", value: order ? `${order.shipTo.name}, ${order.shipTo.line}, ${order.shipTo.city} ${order.shipTo.pin}, ${order.shipTo.stateCode}` : "—" },
            { label: "Carrier", value: s.carrier ?? "—" },
            { label: "Tracking no.", value: s.trackingNo ?? "—" },
            { label: "Shipped on", value: s.shippedAt ? formatDate(s.shippedAt) : "—" },
            {
              label: "Invoice",
              value: s.invoiceId ? (
                <Link href={recordHref("tax-invoices", s.invoiceId)} className="text-primary-text underline">
                  {invoice?.number ?? "Open invoice"}
                </Link>
              ) : (
                "—"
              ),
            },
          ]}
        />
      </div>
      {s.attempts.length > 0 && (
        <ul className="text-sm">
          {s.attempts.map((a, i) => (
            <li key={i}>
              Attempt {i + 1}: {a.reason} ({formatDateTime(a.at)})
            </li>
          ))}
        </ul>
      )}
      <HistoryTimeline entries={history} />
      {order && <MessagesPanel customerId={order.customerId} refId={s.id} />}
    </div>
  );
}
