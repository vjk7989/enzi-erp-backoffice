"use client";

import { can } from "@enzi/domain/access";
import { waitingQty, type OrderLine } from "@enzi/domain/sales/order";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, Field, formatDate, formatDateTime, HistoryTimeline, Input, SimpleTable, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { ALL as ALL_STYLES, skuLabel, stylesHooks } from "@/src/modules/stock/styles/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";
import { businessHooks } from "../business-customers/data";
import { businessOrderHooks, useBusinessOrderAction, type BusinessOrderOp } from "./data";
import { DeliverDialog } from "./deliver-dialog";
import { ReturnDialog, stillOut } from "./return-dialog";
import { orderValue, StatusOf } from "./list";
import { money2 } from "../tax-invoices/format";
import { useCreditNotes, useTaxInvoices } from "../tax-invoices/data";

type Row = OrderLine & { id: string; item: string };
const open = (l: OrderLine) => l.qty - l.cancelledQty - l.shippedQty;

const COLUMNS: ComponentProps<typeof DataTable<Row>>["columns"] = [
  { accessorKey: "item", header: "Item" },
  { accessorKey: "qty", header: "Ordered", meta: { numeric: true } },
  { accessorKey: "reservedQty", header: "Set aside", meta: { numeric: true } },
  { id: "waiting", header: "Waiting", meta: { numeric: true }, accessorFn: waitingQty },
  { accessorKey: "shippedQty", header: "Delivered", meta: { numeric: true } },
  { accessorKey: "cancelledQty", header: "Cancelled", meta: { numeric: true } },
  { accessorKey: "returnedQty", header: "Back", meta: { numeric: true } },
  { accessorKey: "unitPrice", header: "Price without GST", meta: { numeric: true }, cell: ({ row }) => money2(row.original.unitPrice) },
];

export function BusinessOrderDetail({ id }: { id: string }) {
  const { user } = useSession();
  const { data: order, isPending } = businessOrderHooks.useOne(id);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const { data: customer } = businessHooks.useOne(order?.customerId);
  const act = useBusinessOrderAction();
  const { data: invoices = [] } = useTaxInvoices();
  const { data: notes = [] } = useCreditNotes();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancel, setCancel] = useState<Record<number, string>>({});
  const [delivering, setDelivering] = useState(false);
  const [returning, setReturning] = useState("");

  const gate = gateFor({ id, isPending: isPending || !styles, record: order, noun: "business order", back: { label: "Back to business orders", href: "/selling/business-orders" }, loading: { eyebrow: "Selling", title: "Business order" } });
  if (gate || !order || !styles) return gate;

  const run = async (op: BusinessOrderOp, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const res = await act(order.id, op);
      if (!res.ok) return setError(res.error);
      setError("");
      setCancel({});
      toast(done);
    } catch (e) {
      toastFailure(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const rows: Row[] = order.lines.map((l, i) => ({ ...l, id: String(i), item: skuLabel(l.skuId, styles.items) }));
  const cancels = Object.entries(cancel).flatMap(([line, q]) => (Number(q) !== 0 ? [{ line: Number(line), qty: Number(q) }] : []));
  const mayCancel = can(user, "order.change") && order.lines.some((l) => open(l) > 0);

  const toReturn = can(user, "salesReturn.manage") ? order.deliveries.filter((d) => stillOut(d).length > 0) : [];
  const delivery = order.deliveries.find((d) => d.id === returning);
  const pieces = (lines: readonly { qty: number }[]) => lines.reduce((s, l) => s + l.qty, 0);
  const paper = (kind: "tax-invoices" | "credit-notes", id: string) => (
    <Link key={id} href={recordHref(kind, id)} className="text-primary-text underline">
      {(kind === "tax-invoices" ? invoices : notes).find((p) => p.id === id)?.number ?? id}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Business order"
        title={order.number}
        subtitle={customer?.name}
        back={{ label: "Selling · Business orders", href: "/selling/business-orders" }}
        actions={
          <>
            {can(user, "order.fulfil") && (
              <>
                {order.lines.some((l) => waitingQty(l) > 0) && (
                  <Button variant="outline" loading={busy} onClick={() => run({ kind: "reserve" }, "Stock is set aside.")}>
                    Set stock aside
                  </Button>
                )}
                {order.lines.some((l) => l.reservedQty > 0) && <Button onClick={() => setDelivering(true)}>Deliver</Button>}
              </>
            )}
            {toReturn.map((d) => (
              <Button key={d.id} variant="outline" onClick={() => setReturning(d.id)}>
                Goods back from {d.id}
              </Button>
            ))}
          </>
        }
      />
      <div>
        <StatusOf order={order} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {delivering && <DeliverDialog order={order} styles={styles.items} onClose={() => setDelivering(false)} />}
      {delivery && <ReturnDialog order={order} delivery={delivery} styles={styles.items} onClose={() => setReturning("")} />}
      <DataTable data={rows} columns={COLUMNS} caption={`${rows.length} ${rows.length === 1 ? "line" : "lines"} · ${money2(orderValue(order))} without GST`} />
      {order.deliveries.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Deliveries">
          <h2 className="font-display text-base font-semibold">Deliveries</h2>
          <SimpleTable
            caption="Deliveries"
            columns={[
              { key: "number", header: "Delivery" },
              { key: "on", header: "Date" },
              { key: "pieces", header: "Pieces", align: "right" },
              { key: "invoice", header: "Tax invoice" },
              { key: "back", header: "Pieces back", align: "right" },
              { key: "notes", header: "Credit notes" },
            ]}
            rows={order.deliveries.map((d) => ({
              number: d.id,
              on: formatDate(d.on),
              pieces: pieces(d.lines),
              invoice: paper("tax-invoices", d.invoiceId),
              back: pieces(d.returns.flatMap((r) => r.lines)),
              notes: d.returns.length > 0 ? <span className="flex flex-wrap gap-x-3">{d.returns.map((r) => paper("credit-notes", r.creditNoteId))}</span> : "—",
            }))}
          />
        </section>
      )}
      {mayCancel && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Cancel pieces</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-4">
              {rows.map((l, i) =>
                open(l) > 0 ? (
                  <Field key={l.id} label={`Cancel pieces of ${l.item}`} htmlFor={`bo-cancel-${i}`} hint={`${open(l)} not delivered`}>
                    <Input id={`bo-cancel-${i}`} type="number" inputMode="numeric" min={0} value={cancel[i] ?? ""} onChange={(e) => setCancel({ ...cancel, [i]: e.target.value })} />
                  </Field>
                ) : null,
              )}
            </div>
            <div>
              <Button type="button" variant="outline" disabled={busy || cancels.length === 0} onClick={() => run({ kind: "cancel", cancels }, "The pieces are cancelled.")}>
                Cancel pieces
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <DetailPanel
        title="Order"
        items={[
          {
            label: "Customer",
            value: (
              <Link href={recordHref("business-customers", order.customerId)} className="text-primary-text underline">
                {customer?.name ?? order.customerId}
              </Link>
            ),
          },
          { label: "Their order number", value: order.poRef ?? "—" },
          { label: "Taken on", value: formatDate(order.createdAt) },
        ]}
      />
      <HistoryTimeline entries={[...order.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
    </div>
  );
}
