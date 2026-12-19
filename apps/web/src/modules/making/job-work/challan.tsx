"use client";

import { isoDayMs } from "@enzi/domain/dates";
import { Button, EmptyState, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { stageLabel } from "@enzi/domain/production/stages";

import { recordHref } from "@/src/shell/links";
import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { useGstRegistrations } from "../../settings/gstins/data";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { colourName, productionOrderHooks } from "../production-orders/data";

export const challanHref = (orderId: string, jobId: string) => `/making/job-work/challan?order=${encodeURIComponent(orderId)}&job=${encodeURIComponent(jobId)}`;

const inr2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "9 Dec 2026": the year is always printed. */
const fullDay = (d: string) => new Date(isoDayMs(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(", ");

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5 text-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">{title}</h2>
      {children}
    </section>
  );
}

function NotFound() {
  return (
    <EmptyState
      title="That challan was not found."
      description="It may have been deleted, or the link is out of date."
      action={
        <Button asChild variant="outline">
          <Link href="/making/job-work">Back to job work</Link>
        </Button>
      }
    />
  );
}

export function JobWorkChallan({ orderId, jobId }: { orderId: string; jobId: string }) {
  const m = useMasters();
  const { data: order, isLoading } = productionOrderHooks.useOne(orderId);
  const pos = poHooks.useList(ALL_ROWS);
  const styles = stylesHooks.useList(ALL);
  const gst = useGstRegistrations();

  if (isLoading || m.loading || styles.isPending || pos.isPending || gst.isPending) return <Skeleton className="h-40 w-full" />;
  const job = order?.jobs?.find((j) => j.id === jobId);
  if (!order || !job) return <NotFound />;

  const po = pos.data?.items.find((p) => p.id === order.poId);
  const style = styles.data?.items.find((s) => s.id === order.styleId);
  const company = po ? m.company(po.companyId) : undefined;
  const reg = po ? gst.registrations.find((r) => r.locationIds.includes(po.deliverToId)) : undefined;
  const maker = po ? m.supplier(po.supplierId) : undefined;
  const jobber = m.supplier(job.jobberId);
  const addr = (a: NonNullable<typeof maker>["address"]) => (a ? join(a.line1, a.line2, a.city, a.state, a.pin, a.country) : undefined);
  const stage = stageLabel(job.stage);
  const value = job.qty * (style?.cost ?? 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Print</Button>
        <Button variant="outline" asChild>
          <Link href={recordHref("production-orders", order.id)}>Back to the order</Link>
        </Button>
      </div>
      <article className="mx-auto w-full max-w-[210mm] bg-card p-8 text-foreground shadow-sm print:max-w-none print:p-0 print:text-black print:shadow-none">
        <header className="border-b border-border pb-4">
          <h1 className="font-display text-2xl font-semibold">Delivery challan for job work</h1>
          <p className="font-mono text-sm">
            Challan {job.challan} · {fullDay(job.sentOn)}
          </p>
        </header>
        <div className="grid grid-cols-3 gap-6 py-4">
          <Block title="Principal">
            <p className="font-medium">{company?.name ?? "Company not listed"}</p>
            {reg ? <p>GSTIN {reg.gstin}</p> : null}
          </Block>
          <Block title="Sent from">
            <p className="font-medium">{maker?.name ?? "Maker not listed"}</p>
            {maker ? <p>{addr(maker.address) ?? maker.country}</p> : null}
          </Block>
          <Block title="To (job worker)">
            <p className="font-medium">{jobber?.name ?? "Jobber not listed"}</p>
            {jobber ? <p>{addr(jobber.address) ?? jobber.country}</p> : null}
            <p>{jobber?.gstin ? `GSTIN ${jobber.gstin}` : "Not registered"}</p>
          </Block>
        </div>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Goods sent</caption>
          <thead>
            <tr className="border-y border-border text-left">
              <th className="px-2 py-1.5">Description</th>
              <th className="px-2 py-1.5">HSN</th>
              <th className="px-2 py-1.5 text-right">Pieces</th>
              <th className="px-2 py-1.5 text-right">Value</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border">
              <td className="px-2 py-1.5">
                {style?.name ?? order.styleId} · {colourName(order.colourCode)}, pieces for {stage}
              </td>
              <td className="px-2 py-1.5 font-mono">{style?.hsn ?? ""}</td>
              <td className="px-2 py-1.5 text-right font-mono">{job.qty}</td>
              <td className="px-2 py-1.5 text-right font-mono">₹{inr2.format(value)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-4 text-sm">
          Sent for {job.stage} under job work, to be returned to the principal. Production {order.number}, order {po?.number ?? order.poId}.
        </p>
      </article>
    </div>
  );
}

function Chosen() {
  const q = useSearchParams();
  const order = q.get("order")?.trim();
  const job = q.get("job")?.trim();
  return order && job ? <JobWorkChallan orderId={order} jobId={job} /> : <NotFound />;
}

export function JobWorkChallanRoute() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <Chosen />
    </Suspense>
  );
}
