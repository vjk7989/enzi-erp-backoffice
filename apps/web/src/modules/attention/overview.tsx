"use client";

import {
  Button,
  DataTable,
  KpiStrip,
  KpiStripItem,
  KpiTile,
  ProgressBar,
  Skeleton,
  formatDate,
  formatINR,
  formatINRCompact,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PageHeader } from "@/src/shell/page-header";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { useMasters } from "@/src/modules/buying/masters";
import { quoteHooks } from "@/src/modules/buying/quotes/data";
import { requisitionHooks } from "@/src/modules/buying/requisitions/data";

import { buyingOverview, type LatePo, type SupplierSpend } from "./buying-numbers";
import { useAttention } from "./use-attention";
import { recordHref } from "@/src/shell/links";

export function BuyingOverview() {
  const router = useRouter();
  const att = useAttention();
  const pos = poHooks.useList(ALL_ROWS);
  const rfqs = quoteHooks.useList(ALL_ROWS);
  const reqs = requisitionHooks.useList(ALL_ROWS);
  const m = useMasters();

  if (att.loading || pos.isPending || rfqs.isPending || reqs.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-12 w-1/2" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  const o = buyingOverview({
    pos: pos.data?.items ?? [],
    rfqs: rfqs.data?.items ?? [],
    requisitions: reqs.data?.items ?? [],
    awaitingDecision: att.all.length,
  });
  const p = o.pipeline;
  const supplier = (id: string) => m.supplier(id)?.name ?? "A supplier";
  const topSpend = o.topSuppliers[0]?.spendInr ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={o.late.length === 0 ? "Buying is on track" : `${o.late.length} ${o.late.length === 1 ? "order is" : "orders are"} late`}
        subtitle={`${formatINRCompact(o.openValueInr)} is out on ${o.openCount} open ${o.openCount === 1 ? "order" : "orders"}, and ${att.all.length} ${att.all.length === 1 ? "thing is" : "things are"} waiting for a decision.`}
        actions={
          <Button asChild>
            <Link href="/buying/purchase-orders/new">New purchase order</Link>
          </Button>
        }
      />
      <div className="mt-6 grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Open order value" value={formatINRCompact(o.openValueInr)} meta={`${o.openCount} open orders, in rupees`} />
        <KpiTile
          label="Late orders"
          value={o.late.length}
          warn={o.late.length > 0}
          meta={o.late[0] ? `The oldest is ${o.late[0].daysLate} days late` : "Nothing is overdue"}
          metaTone={o.late.length > 0 ? "warning" : "success"}
        />
        <KpiTile
          label="Awaiting a decision"
          value={o.awaitingDecision}
          attention={o.awaitingDecision > 0}
          meta={<Link href="/needs-attention" className="text-primary-text underline">See who is waiting</Link>}
        />
        <KpiTile label="Committed this season" value={formatINRCompact(o.committedInr)} meta={`Orders placed since ${formatDate(o.committedSince)}`} />
      </div>

      <section className="mt-8" aria-label="Where the orders are">
        <h2 className="mb-3 font-display text-lg font-semibold">From ask to arrival</h2>
        <KpiStrip>
          <KpiStripItem
            tone="warning"
            attention={p.requisitionsToApprove > 0}
            label="Requisitions"
            value={p.requisitionsToApprove + p.requisitionsApproved}
            meta={`${p.requisitionsToApprove} to approve · ${p.requisitionsApproved} approved`}
            href="/buying/requisitions"
          />
          <KpiStripItem tone="warning" label="Quotes" value={p.quotesOut + p.quotesIn} meta={`${p.quotesIn} ready to compare · ${p.quotesOut} out`} href="/buying/quotes" />
          <KpiStripItem tone="info" label="Sent or confirmed" value={p.sentOrConfirmed} meta={formatINRCompact(p.sentOrConfirmedInr)} href="/buying/purchase-orders?status=sent,materials-issued,confirmed" />
          <KpiStripItem tone="info" label="In production" value={p.inProduction} meta="orders at the mill" href="/buying/purchase-orders?status=in-production" />
          <KpiStripItem tone="info" label="Shipped" value={p.shipped} meta="on the way" href="/buying/purchase-orders?status=shipped" />
          <KpiStripItem tone="success" label="Received" value={p.received + p.partlyReceived} meta={`${p.partlyReceived} partly received`} href="/buying/purchase-orders?status=partly-received,received" />
        </KpiStrip>
      </section>

      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold">Late orders</h2>
          <DataTable<LatePo>
            caption="Oldest first"
            data={o.late}
            emptyText="No order is late."
            onRowClick={(l) => router.push(recordHref("purchase-orders", l.po.id))}
            columns={[
              {
                id: "number",
                header: "Order",
                accessorFn: (l) => l.po.number,
                cell: ({ row }) => (
                  <Link href={recordHref("purchase-orders", row.original.po.id)} className="font-mono font-semibold text-primary-text underline">
                    {row.original.po.number}
                  </Link>
                ),
              },
              { id: "supplier", header: "Supplier", accessorFn: (l) => supplier(l.po.supplierId) },
              { id: "due", header: "Was due", accessorFn: (l) => l.dueDate, cell: ({ row }) => formatDate(row.original.dueDate) },
              { id: "late", header: "Days late", accessorFn: (l) => l.daysLate, meta: { numeric: true, highlight: (l: LatePo) => l.daysLate >= 7 } },
            ]}
          />
        </section>
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold">Where the money goes</h2>
          <DataTable<SupplierSpend>
            caption="Top suppliers by spend, in rupees"
            data={o.topSuppliers}
            emptyText="No orders placed yet."
            onRowClick={(s) => router.push(recordHref("suppliers", s.supplierId))}
            columns={[
              {
                id: "supplier",
                header: "Supplier",
                accessorFn: (s) => supplier(s.supplierId),
                cell: ({ row }) => (
                  <div className="flex flex-col gap-1">
                    <span className="font-semibold">{supplier(row.original.supplierId)}</span>
                    <ProgressBar aria-label={`${supplier(row.original.supplierId)} share of the top spend`} value={row.original.spendInr} max={topSpend} size={4} className="max-w-40" />
                  </div>
                ),
              },
              { id: "orders", header: "Orders", accessorFn: (s) => s.orders, meta: { numeric: true } },
              { id: "spend", header: "Spend", accessorFn: (s) => s.spendInr, cell: ({ row }) => formatINR(row.original.spendInr), meta: { numeric: true } },
              { id: "short", header: "Short", accessorFn: (s) => s.shortPct ?? 0, cell: ({ row }) => (row.original.shortPct === null ? "—" : `${row.original.shortPct}%`), meta: { numeric: true } },
            ]}
          />
        </section>
      </div>
    </>
  );
}
