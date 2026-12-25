"use client";

import {
  canDecideInvoice,
  canMatchInvoice,
  invoiceSubtotal,
  invoiceTolerated,
  lineCause,
  matchInvoice,
  releaseInvoice,
  runMatch,
  toleranceFigures,
  transitionInvoice,
  type LineMatch,
  type SupplierInvoice,
} from "@enzi/domain/procurement/supplier-invoice";
import { canRaiseReturn } from "@enzi/domain/procurement/return-note";
import {
  Button,
  Card,
  DataTable,
  DetailPanel,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  HistoryTimeline,
  Skeleton,
  Stepper,
  Swatch,
  Textarea,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/src/data/session";
import { Attachments } from "../attachments";
import { PageHeader } from "@/src/shell/page-header";
import { useMasters } from "../masters";
import { tdsAtApproval } from "../tds";
import { poHooks } from "../purchase-orders/data";
import { formatRate } from "../purchase-orders/format";
import { Money, swatchOf, type Columns } from "../purchase-orders/ui";
import { runHooks } from "../../money/payment-runs/data";
import { invoiceHooks, rejectInvoiceNow } from "./data";
import { InvoiceStatusPill } from "./ui";
import { recordHref } from "@/src/shell/links";

type Ask = "hold" | "accept" | "reject";

const ASK: Record<Ask, { title: string; description: string; field: string; go: string }> = {
  hold: { title: "Hold the payment?", description: "Nothing is paid until you release it. Say why, so the next person knows.", field: "Why is it held?", go: "Hold the payment" },
  accept: { title: "Accept the difference?", description: "The invoice is approved as billed. Say why the difference is fine.", field: "Why is the difference accepted?", go: "Approve it" },
  reject: { title: "Reject the invoice?", description: "This is final. It stops counting as billed, and the supplier's number can be entered again.", field: "Why is it rejected?", go: "Reject it" },
};

const STEPS = ["Draft", "Matched", "Approved", "Paid"];
const stepOf = (s: SupplierInvoice["status"], heldFrom?: SupplierInvoice["status"]) => {
  const at = s === "on-hold" ? (heldFrom ?? "draft") : s;
  return at === "draft" ? 0 : at === "approved" ? 2 : at === "paid" ? 3 : 1;
};

export function InvoiceDetail({ id }: { id: string }) {
  const { user } = useSession();
  const m = useMasters();
  const { data: invoice, isLoading } = invoiceHooks.useOne(id);
  const { data: po } = poHooks.useOne(invoice?.poId);
  const { data: siblings } = invoiceHooks.useList({ pageSize: 10_000, filters: { poId: invoice?.poId ?? "" } });
  const update = invoiceHooks.useUpdate();
  const qc = useQueryClient();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState("");
  const runs = runHooks.useList({ pageSize: 10_000 });
  const back = { label: "Buying · Supplier invoices", href: "/buying/invoices" };

  if (isLoading || m.loading || (invoice && !po)) return <Skeleton className="h-40 w-full" aria-busy />;
  if (!invoice || !po) {
    return (
      <EmptyState
        title="We can't find that invoice."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to supplier invoices</Link>
          </Button>
        }
      />
    );
  }

  const supplier = m.supplierName(invoice.supplierId);
  const match = matchInvoice(po, invoice, siblings?.items ?? []);
  const ctx = () => ({ user, at: new Date().toISOString() });
  const cur = po.currency;
  const sub = invoiceSubtotal(invoice);
  const tax = Math.round(invoice.lines.reduce((s, l) => s + (l.qty * l.rate * (po.lines.find((x) => x.id === l.poLineId)?.taxPct ?? 0)) / 100, 0) * 100) / 100;
  const over = match.difference > 0;
  const save = async (r: { ok: true; patch: Parameters<typeof update.mutateAsync>[0]["patch"] } | { ok: false; error: string }, message: string) => {
    if (!r.ok) {
      toast(r.error);
      return;
    }
    await update.mutateAsync({ id: invoice.id, patch: r.patch });
    toast(message);
  };

  const decide = async (message: string, note?: string) => {
    const r = transitionInvoice(invoice, "approved", ctx(), { note });
    // TDS is fixed at the first approval; a document that has it keeps it.
    const tds = r.ok && !invoice.tds ? await tdsAtApproval("invoice", invoice.id) : undefined;
    await save(r.ok && tds ? { ok: true, patch: { ...r.patch, tds } } : r, message);
  };
  const reject = async (reason: string) => {
    const error = await rejectInvoiceNow(invoice.id, reason, ctx());
    await Promise.all([qc.invalidateQueries({ queryKey: ["supplier-invoices"] }), qc.invalidateQueries({ queryKey: ["purchase-orders"] })]);
    toast(error ?? `${invoice.supplierRef} is rejected.`);
  };
  const paidIn = runs.data?.items.find((r) => r.status === "paid" && r.items.some((i) => i.invoiceIds.includes(invoice.id)));

  const columns: Columns<LineMatch> = [
    {
      id: "line",
      header: "Line",
      accessorFn: (l) => l.poLineId,
      cell: ({ row }) => {
        const pl = po.lines.find((x) => x.id === row.original.poLineId);
        const mat = pl ? m.material(pl.materialId) : undefined;
        return (
          <span className="flex items-center gap-3 py-1.5">
            <Swatch color={swatchOf(mat?.colour)} size={28} />
            <span className="font-semibold">{m.materialLabel(pl?.materialId)}</span>
          </span>
        );
      },
    },
    { id: "ordered", header: "Ordered", accessorFn: (l) => l.orderedQty, cell: ({ row }) => formatQty(row.original.orderedQty, uomOf(row.original)), meta: { numeric: true } },
    { id: "received", header: "Received", accessorFn: (l) => l.receivedQty, cell: ({ row }) => formatQty(row.original.receivedQty, uomOf(row.original)), meta: { numeric: true } },
    { id: "billed", header: "Billed", accessorFn: (l) => l.invoicedQty, cell: ({ row }) => formatQty(row.original.invoicedQty, uomOf(row.original)), meta: { numeric: true } },
    { id: "poRate", header: "Order rate", accessorFn: (l) => l.poRate, cell: ({ row }) => formatRate(row.original.poRate, cur), meta: { numeric: true } },
    { id: "rate", header: "Billed rate", accessorFn: (l) => l.invoicedRate, cell: ({ row }) => formatRate(row.original.invoicedRate, cur), meta: { numeric: true } },
    {
      id: "difference",
      header: "Difference",
      accessorFn: (l) => l.difference,
      cell: ({ row }) => (row.original.difference === 0 ? "—" : formatMoney(row.original.difference, cur)),
      meta: { numeric: true, highlight: (l) => l.difference !== 0 },
    },
    { id: "cause", header: "Cause", accessorFn: (l) => lineCause(l) ?? "", cell: ({ row }) => lineCause(row.original) ?? "—" },
  ];
  function uomOf(l: LineMatch) {
    return po!.lines.find((x) => x.id === l.poLineId)?.uom ?? "";
  }

  const rejected = invoice.status === "rejected";
  const title = rejected
    ? `Invoice ${invoice.supplierRef} from ${supplier} is rejected`
    : invoice.status === "paid"
      ? `Invoice ${invoice.supplierRef} from ${supplier} is paid`
      : invoice.status === "approved"
        ? `Invoice ${invoice.supplierRef} from ${supplier} is approved for payment`
        : invoice.status === "on-hold"
          ? `Payment of invoice ${invoice.supplierRef} from ${supplier} is on hold`
          : invoice.status === "draft"
            ? `Invoice ${invoice.supplierRef} from ${supplier} has not been matched yet`
            : match.status === "matched" || invoice.status === "matched"
              ? `Invoice ${invoice.supplierRef} from ${supplier} matches the order and the delivery`
              : `Invoice ${invoice.supplierRef} from ${supplier} bills ${formatMoney(Math.abs(match.difference), cur)} ${over ? "more" : "less"} than the order and the delivery come to`;

  const showCard = invoice.status === "difference";
  const decider = canDecideInvoice(user);
  const raiser = canRaiseReturn(user);
  // Approved, also when held, is in the books: that takes a credit note instead.
  const from = invoice.status === "on-hold" ? (invoice.heldFrom ?? "draft") : invoice.status;
  const rejectable = decider && ["draft", "matched", "difference"].includes(from);
  const first = match.lines.find((l) => l.difference > 0);
  const overQty = first ? first.invoicedQty - Math.min(first.invoicedQty, first.payableQty) : 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={invoice.number}
        title={title}
        back={back}
        actions={
          <>
            {invoice.status === "draft" && canMatchInvoice(user) ? (
              <Button onClick={() => void save(
                    runMatch(invoice, match, ctx(), { currency: cur }),
                    match.status === "matched"
                      ? "Matched. The invoice agrees with the order and the delivery."
                      : invoiceTolerated(match, cur)
                        ? `${invoice.supplierRef} is within the invoice tolerance (${toleranceFigures(match, cur).diff} of ${toleranceFigures(match, cur).band}).`
                        : "Matched. The invoice differs, so it needs a decision.",
                  )
                }
              >
                Match it to the order
              </Button>
            ) : null}
            {invoice.status === "matched" && decider ? <Button onClick={() => void decide(`${invoice.supplierRef} is approved for payment.`)}>Approve for payment</Button> : null}
            {invoice.status === "on-hold" && decider ? (
              <Button onClick={() => void save(releaseInvoice(invoice, ctx()), `${invoice.supplierRef} is released.`)}>Release the hold</Button>
            ) : null}
            {["matched", "approved"].includes(invoice.status) && decider ? (
              <Button variant="outline" onClick={() => setAsk("hold")}>
                Hold the payment
              </Button>
            ) : null}
            {rejectable ? (
              <Button variant="destructive" onClick={() => setAsk("reject")}>
                Reject
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-3">
        <InvoiceStatusPill status={invoice.status} />
        {rejected ? null : <Stepper steps={STEPS} current={stepOf(invoice.status, invoice.heldFrom)} attention={showCard || invoice.status === "on-hold"} />}
      </div>

      {invoice.status === "on-hold" && invoice.holdReason ? <p className="text-sm">On hold: {invoice.holdReason}</p> : null}
      {rejected ? <p className="text-sm">Rejected: {invoice.rejectReason}</p> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {showCard ? (
            <Card className="gap-3 px-6 shadow-raised">
              <h2 className="font-display text-2xl font-bold tracking-tight">
                {over && first && overQty > 0 ? `${formatQty(overQty, uomOf(first))} billed that we cannot match` : over ? "The billed rate is above the order" : "The invoice does not agree with the order"}
              </h2>
              <p className="max-w-prose text-[14.5px]">
                {over
                  ? `${supplier} billed ${formatMoney(sub, cur)} for goods and rates that come to ${formatMoney(sub - match.difference, cur)} on the order and the delivery. A credit note would be ${formatMoney(match.difference, cur)} plus ${formatMoney(match.differenceInclTax - match.difference, cur)} tax, ${formatMoney(match.differenceInclTax, cur)} in all.`
                  : `${supplier} billed ${formatMoney(sub, cur)}, which is ${formatMoney(Math.abs(match.difference), cur)} less than the order and the delivery come to. Check the rates before paying.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {over && raiser ? (
                  <Button asChild>
                    <Link href={`/buying/returns/new?po=${po.id}&kind=short&invoice=${encodeURIComponent(invoice.supplierRef)}`}>Ask for a credit note</Link>
                  </Button>
                ) : null}
                {decider ? (
                  <Button variant="outline" onClick={() => setAsk("accept")}>
                    Approve and accept the difference
                  </Button>
                ) : null}
                {decider ? (
                  <Button variant="ghost" onClick={() => setAsk("hold")}>
                    Hold the payment
                  </Button>
                ) : null}
              </div>
            </Card>
          ) : null}
          <DataTable data={match.lines} columns={columns} caption="Billed quantity is compared with what arrived and was not already billed; billed rates with the order's." />
        </div>
        <div className="flex flex-col gap-6">
          <DetailPanel
            items={[
              { label: "Supplier", value: supplier },
              {
                label: "Order",
                value: (
                  <Link href={recordHref("purchase-orders", po.id)} className="font-mono font-semibold text-primary-text underline">
                    {po.number}
                  </Link>
                ),
              },
              { label: "Their number", value: <span className="font-mono">{invoice.supplierRef}</span> },
              { label: "Dated", value: formatDate(invoice.invoiceDate) },
              { label: "Due", value: formatDate(invoice.dueDate) },
              { label: "Value", value: <Money amount={sub} currency={cur} fxRate={po.fxRate} /> },
              { label: "Tax", value: <Money amount={tax} currency={cur} fxRate={po.fxRate} /> },
              ...(invoice.tds
                ? [
                    {
                      label: "TDS",
                      value: (
                        <span className="flex flex-col gap-1">
                          <span data-numeric className="font-mono">{formatMoney(invoice.tds.amount, "INR")}</span>
                          <span className="text-muted-foreground">{invoice.tds.note}</span>
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(paidIn
                ? [
                    {
                      label: "Paid in",
                      value: (
                        <Link href={recordHref("payment-runs", paidIn.id)} className="font-mono font-semibold text-primary-text underline">
                          {paidIn.number}
                        </Link>
                      ),
                    },
                  ]
                : []),
              ...(invoice.resolution ? [{ label: invoice.resolution.startsWith("Within the invoice tolerance") ? "Accepted tolerance" : "Accepted", value: invoice.resolution }] : []),
            ]}
          />
          <Attachments items={invoice.attachments} canEdit={canMatchInvoice(user)} by={user.name} onChange={(attachments) => update.mutateAsync({ id: invoice.id, patch: { attachments } }).then(() => undefined)} />
          <HistoryTimeline entries={[...invoice.history].reverse().map((h) => ({ at: formatDateTime(h.at), text: h.text }))} />
        </div>
      </div>

      <Dialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">{ASK[ask ?? "accept"].title}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">{ASK[ask ?? "accept"].description}</DialogDescription>
          <Field label={ASK[ask ?? "accept"].field} htmlFor="inv-note">
            <Textarea id="inv-note" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Not yet</Button>
            </DialogClose>
            <Button
              disabled={text.trim() === ""}
              onClick={() => {
                if (ask === "hold") void save(transitionInvoice(invoice, "on-hold", ctx(), { note: text }), `Payment of ${invoice.supplierRef} is held.`);
                else if (ask === "reject") void reject(text);
                else void decide(`${invoice.supplierRef} is approved with the difference accepted.`, text);
                setAsk(null);
                setText("");
              }}
            >
              {ASK[ask ?? "accept"].go}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
