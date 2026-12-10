"use client";

import {
  Button,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  EmptyState,
  HistoryTimeline,
  Skeleton,
  Stepper,
  formatDate,
  formatINR,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";

import { can as canDo } from "@/src/data/permissions";
import { PageHeader } from "@/src/shell/page-header";

import { useActor } from "../requisitions/ctx";
import { requisitionHooks } from "../requisitions/data";
import { cancelRfq, quoteTotals, recordQuote, sendRfq, type Rfq, type RfqPatch, type SupplierQuote } from "@enzi/domain/procurement/quote-request";
import { isBuyer } from "@enzi/domain/procurement/requisition";
import { useMasters } from "../masters";
import { StateLine, timelineEntries } from "../requisitions/shared";
import { quoteHooks } from "./data";
import { RecordQuoteDialog } from "./record-quote";
import { recordHref, compareHref } from "@/src/shell/links";

const stepsFor = (s: Rfq["status"]): { steps: string[]; current: number } =>
  s === "cancelled"
    ? { steps: ["Draft", "Sent", "Cancelled"], current: 2 }
    : { steps: ["Draft", "Sent", "Quotes in", "Awarded"], current: ["draft", "sent", "quotes-in", "awarded"].indexOf(s) };

export function QuoteDetail({ id }: { id: string }) {
  const { supplierName } = useMasters();
  const { user, ctx } = useActor();
  const q = quoteHooks.useOne(id);
  const update = quoteHooks.useUpdate();
  const req = requisitionHooks.useOne(q.data?.requisitionId);

  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  const rfq = q.data;
  if (!rfq) {
    return (
      <EmptyState
        title="We could not find that quote request."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/quotes">Back to quotes</Link>
          </Button>
        }
      />
    );
  }

  const apply = async (r: { ok: true; patch: RfqPatch } | { ok: false; error: string }, message: string) => {
    if (!r.ok) {
      toast(r.error);
      return;
    }
    await update.mutateAsync({ id: rfq.id, patch: r.patch });
    toast(message);
  };

  const record = (quote: SupplierQuote) =>
    void apply(recordQuote(rfq, quote, supplierName(quote.supplierId), ctx()), `The quote from ${supplierName(quote.supplierId)} is saved.`);

  const buyer = isBuyer(user);
  const open = rfq.status === "sent" || rfq.status === "quotes-in";
  const totals = quoteTotals(rfq);
  const { steps, current } = stepsFor(rfq.status);
  const n = rfq.supplierIds.length;

  const recordButton = (primary: boolean) => (
    <RecordQuoteDialog rfq={rfq} onRecord={record} trigger={<Button variant={primary ? "primary" : "outline"}>Record a quote</Button>} />
  );

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={rfq.title}
        subtitle={`Asked ${n} ${n === 1 ? "supplier" : "suppliers"} · answers due ${formatDate(rfq.dueDate)} · ${rfq.quotes.length} of ${n} quotes in`}
        back={{ label: "Quotes", href: "/buying/quotes" }}
        actions={
          buyer && (
            <>
              {(rfq.status === "draft" || open) && (
                <ConfirmDialog
                  trigger={<Button variant="destructive">Cancel this request</Button>}
                  title="Cancel this quote request?"
                  description="Suppliers are no longer waiting on you, and nobody can record or award quotes on it."
                  confirmLabel="Cancel the request"
                  destructive
                  onConfirm={() => void apply(cancelRfq(rfq, ctx()), `${rfq.number} is cancelled.`)}
                />
              )}
              {rfq.status === "draft" && (
                <Button onClick={() => void apply(sendRfq(rfq, ctx()), `${rfq.number} is sent to ${n} ${n === 1 ? "supplier" : "suppliers"}.`)}>
                  Send to {n} {n === 1 ? "supplier" : "suppliers"}
                </Button>
              )}
              {rfq.status === "sent" && recordButton(true)}
              {rfq.status === "quotes-in" && (
                <>
                  {recordButton(false)}
                  <Button asChild>
                    <Link href={compareHref(rfq.id)}>Compare the quotes</Link>
                  </Button>
                </>
              )}
              {rfq.status === "awarded" && (
                <>
                  <Button asChild variant="outline">
                    <Link href={compareHref(rfq.id)}>See the comparison</Link>
                  </Button>
                  {canDo(user, "po.raise") && (
                    <Button asChild>
                      <Link href={`/buying/purchase-orders/new?fromQuote=${rfq.id}`}>Raise the purchase order</Link>
                    </Button>
                  )}
                </>
              )}
            </>
          )
        }
      />
      <StateLine status={rfq.status} number={rfq.number} />
      {!buyer && <p className="mt-2 text-sm text-muted-foreground">Sourcing or the founder run quote requests.</p>}
      <div className="mt-6">
        <Stepper steps={steps} current={current} attention={rfq.status === "cancelled"} aria-label="Where this request is" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable<Rfq["lines"][number]>
            caption={`What ${rfq.number} asks for`}
            data={rfq.lines}
            columns={[
              { accessorKey: "description", header: "Item" },
              { id: "qty", header: "Quantity", accessorFn: (l) => l.qty, cell: ({ row }) => formatQty(row.original.qty, row.original.uom), meta: { numeric: true } },
            ]}
          />
          <DataTable<string>
            caption="Who we asked"
            data={rfq.supplierIds}
            columns={[
              { id: "supplier", header: "Supplier", accessorFn: (sid) => supplierName(sid) },
              {
                id: "answer",
                header: "Answer",
                accessorFn: (sid) => (rfq.quotes.some((x) => x.supplierId === sid) ? "Quote in" : "Waiting"),
              },
              {
                id: "lead",
                header: "Lead time",
                accessorFn: (sid) => rfq.quotes.find((x) => x.supplierId === sid)?.leadTimeDays ?? 0,
                cell: ({ row }) => {
                  const days = rfq.quotes.find((x) => x.supplierId === row.original)?.leadTimeDays;
                  return days === undefined ? "—" : `${days} days`;
                },
                meta: { numeric: true },
              },
              {
                id: "total",
                header: "Total",
                accessorFn: (sid) => totals.find((t) => t.supplierId === sid)?.totalInr ?? 0,
                cell: ({ row }) => {
                  const t = totals.find((x) => x.supplierId === row.original);
                  return !t ? "—" : t.totalInr === null ? "Not every line" : formatINR(t.totalInr);
                },
                meta: { numeric: true },
              },
            ]}
          />
        </div>
        <DetailPanel
          title="Details"
          items={[
            { label: "Answer by", value: formatDate(rfq.dueDate) },
            { label: "Suppliers", value: n },
            ...(req.data ? [{ label: "From", value: <Link href={recordHref("requisitions", req.data.id)} className="font-mono text-primary-text underline">{req.data.number}</Link> }] : []),
            ...(rfq.awardedSupplierId ? [{ label: "Awarded to", value: supplierName(rfq.awardedSupplierId) }] : []),
            ...(rfq.comparisonNote ? [{ label: "Why", value: rfq.comparisonNote }] : []),
          ]}
        />
      </div>
      <HistoryTimeline className="mt-8 max-w-3xl" entries={timelineEntries(rfq.history)} />
    </>
  );
}
