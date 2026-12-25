"use client";

import {
  acknowledgeReturn,
  canRaiseReturn,
  canSettleReturn,
  returnLineSubtotal,
  returnLineTax,
  returnTotals,
  settleReturn,
  type ReturnLine,
  type ReturnNote,
} from "@enzi/domain/procurement/return-note";
import {
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  EmptyState,
  HistoryTimeline,
  Skeleton,
  formatDate,
  formatDateTime,
  formatINR,
  formatMoney,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { poHooks } from "../purchase-orders/data";
import { useMasters } from "../masters";
import type { Columns } from "../purchase-orders/ui";
import { returnHooks, returnRepo } from "./data";
import { SendDialog } from "./send-dialog";
import { ReturnStatusPill, typeLabel } from "./ui";
import { recordHref } from "@/src/shell/links";

export function ReturnDetail({ id }: { id: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: note, isLoading } = returnHooks.useOne(id);
  const { data: po } = poHooks.useOne(note?.poId);
  const update = returnHooks.useUpdate();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);

  if (isLoading) return <Skeleton className="h-64 w-full" aria-busy />;
  if (!note) {
    return (
      <EmptyState
        title="We could not find this note."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/returns">Back to returns and notes</Link>
          </Button>
        }
      />
    );
  }

  const supplier = m.supplier(note.supplierId);
  const totals = returnTotals(note);
  const money = (n: number) => formatMoney(n, note.currency);
  const allowed = canSettleReturn(user);

  // One save at a time, judged against the latest stored record rather than what is on screen.
  const act = async (run: typeof acknowledgeReturn, done: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const latest = (await returnRepo.get(note.id)) ?? note;
      const r = run(latest, { user, at: new Date().toISOString() });
      if (!r.ok) {
        toast(r.error);
        return;
      }
      await update.mutateAsync({ id: note.id, patch: r.patch });
      toast(done);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const columns: Columns<ReturnLine> = [
    { accessorKey: "description", header: "Item" },
    { id: "qty", header: "Quantity", meta: { numeric: true }, accessorFn: (l) => l.qty, cell: ({ row }) => formatQty(row.original.qty, row.original.uom) },
    { id: "rate", header: "Rate", meta: { numeric: true }, accessorFn: (l) => l.rate, cell: ({ row }) => money(row.original.rate) },
    { id: "tax", header: "Tax", meta: { numeric: true }, accessorFn: (l) => returnLineTax(l), cell: ({ row }) => `${row.original.taxPct}% · ${money(returnLineTax(row.original))}` },
    { id: "amount", header: "Amount", meta: { numeric: true }, accessorFn: (l) => returnLineSubtotal(l) + returnLineTax(l), cell: ({ getValue }) => money(getValue<number>()) },
  ];

  const sentence = (n: ReturnNote) =>
    n.type === "goods-return" ? "Goods we are sending back." : n.type === "debit-note" ? "We bill the supplier for this." : "We ask the supplier for a credit note.";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={typeLabel(note)}
        title={`${typeLabel(note)} to ${supplier?.name ?? "the supplier"}`}
        subtitle={`${sentence(note)} ${note.reason}`}
        back={{ label: "Buying · Returns and notes", href: "/buying/returns" }}
        actions={
          note.type === "goods-return" && note.status === "raised" ? (
            canRaiseReturn(user) ? <Button onClick={() => setSendOpen(true)}>Mark as sent</Button> : null
          ) : allowed && note.status === (note.type === "goods-return" ? "sent" : "raised") ? (
            <Button loading={busy} onClick={() => act(acknowledgeReturn, `${note.number} is acknowledged by the supplier.`)}>Supplier acknowledged it</Button>
          ) : allowed && note.status === "acknowledged" && (note.type === "debit-note" || note.supplierCredit) ? (
            <p className="max-w-xs text-sm text-muted-foreground">Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits).</p>
          ) : allowed && note.status === "acknowledged" ? (
            <ConfirmDialog
              trigger={<Button loading={busy}>Mark as settled</Button>}
              title={`Mark ${note.number} as settled?`}
              description={`This closes the note for ${formatINR(totals.totalInr)}. It cannot be undone.`}
              confirmLabel="Mark as settled"
              onConfirm={() => act(settleReturn, `${note.number} is settled.`)}
            />
          ) : null
        }
      />
      {sendOpen && <SendDialog note={note} onClose={() => setSendOpen(false)} />}
      <p className="flex items-center gap-2 text-sm">
        <ReturnStatusPill status={note.status} />
        <span className="font-mono text-[13px] font-semibold">{note.number}</span>
      </p>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={note.lines} columns={columns} caption={`${note.lines.length} ${note.lines.length === 1 ? "line" : "lines"}`} />
          <Card>
            <CardContent className="flex flex-wrap items-baseline justify-between gap-2 pt-4 text-sm">
              <span className="text-muted-foreground">
                {money(totals.subtotal)} plus {money(totals.tax)} tax
              </span>
              <span data-numeric className="font-mono text-base font-semibold">
                {money(totals.total)}
                {note.currency !== "INR" && <span className="text-muted-foreground"> · {formatINR(totals.totalInr)}</span>}
              </span>
            </CardContent>
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <DetailPanel
            title="Details"
            items={[
              {
                label: "Supplier",
                value: supplier ? (
                  <Link href={recordHref("suppliers", supplier.id)} className="text-primary-text underline">
                    {supplier.name}
                  </Link>
                ) : (
                  "Unknown"
                ),
              },
              {
                label: "Order",
                value: (
                  <Link href={recordHref("purchase-orders", note.poId)} className="font-mono text-primary-text underline">
                    {po?.number ?? note.poId}
                  </Link>
                ),
              },
              ...(note.receiptId
                ? [{ label: "Receipt", value: <Link href={recordHref("receipts", note.receiptId)} className="text-primary-text underline">Open the receipt</Link> }]
                : []),
              ...(note.invoiceId ? [{ label: "Invoice", value: <span className="font-mono">{note.invoiceId}</span> }] : []),
              { label: "Value", value: <span data-numeric className="font-mono">{formatINR(totals.totalInr)}</span> },
              { label: "Raised", value: formatDate(note.raisedOn) },
              ...(note.sent
                ? [
                    { label: "Sent", value: formatDate(note.sent.on) },
                    { label: "Sent from", value: m.location(note.sent.locationId)?.name ?? note.sent.locationId },
                  ]
                : []),
              ...(note.supplierCredit
                ? [{ label: "Supplier credit note", value: `${note.supplierCredit.ref} · ${formatDate(note.supplierCredit.date)} · ${money(note.supplierCredit.amount)}` }]
                : []),
            ]}
          />
          <HistoryTimeline entries={[...note.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: h.text }))} />
        </div>
      </div>
    </div>
  );
}
