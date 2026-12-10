"use client";

import { ROLES } from "@enzi/domain/access";
import { issuedQty, requiredQty } from "@enzi/domain/procurement/work-order";
import { isJobWork, lineSubtotal, poStatusLabel, poTotals, type PoLine, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { Button, EmptyState, formatDate, formatQty, Skeleton } from "@enzi/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { recordHref } from "@/src/shell/links";
import { useMasters } from "../masters";
import { poHooks } from "./data";
import { formatRate, materialLabel } from "./format";

const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
const inr2 = new Intl.NumberFormat("en-IN", two);
const west2 = new Intl.NumberFormat("en-US", two);
/** Exact amounts for a printed order: always two decimals. */
const money2 = (n: number, currency: string) => (currency === "INR" ? `₹${inr2.format(n)}` : `${currency} ${west2.format(n)}`);

const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label ?? id;
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(", ");

/** Kept apart so a discount column can sit beside it later. */
function LineAmount({ line, currency }: { line: PoLine; currency: string }) {
  return <td className="px-2 py-1.5 text-right font-mono">{money2(lineSubtotal(line), currency)}</td>;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5 text-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">{title}</h2>
      {children}
    </section>
  );
}

/** Approved levels in words, only from a live round: never on a draft, never from a rejected, returned or withdrawn round. */
export function approvalLines(po: Pick<PurchaseOrder, "approval" | "status">): string[] {
  if (po.status === "draft" || (po.approval?.outcome !== "pending" && po.approval?.outcome !== "approved")) return [];
  const done = (po.approval?.levels ?? []).filter((l) => l.status === "approved");
  return done.map((l) => `Approved by ${l.by ?? "someone"}, ${roleLabel(l.role)}${l.at ? `, ${formatDate(l.at)}` : ""}`);
}

export const isUnapproved = (po: Pick<PurchaseOrder, "status">) => po.status === "draft" || po.status === "pending-approval";

export function PurchaseOrderPrint({ id }: { id: string }) {
  const m = useMasters();
  const { data: po, isLoading } = poHooks.useOne(id);

  if (isLoading || m.loading) return <Skeleton className="h-40 w-full" />;
  if (!po) {
    return (
      <EmptyState
        title="We can't find that purchase order."
        description="It may have been deleted, or the link is out of date."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/purchase-orders">Back to purchase orders</Link>
          </Button>
        }
      />
    );
  }

  const company = m.company(po.companyId);
  const supplier = m.supplier(po.supplierId);
  const deliverTo = m.location(po.deliverToId);
  const contact = supplier?.contacts[0];
  const t = poTotals(po);
  const foreign = po.currency !== "INR";
  const stamps = approvalLines(po);
  const draft = isUnapproved(po);
  const rev = po.revision ?? 0;
  const jobWork = isJobWork(po);
  const dues = [...new Set(po.lines.map((l) => l.dueDate))].sort();
  const discounted = po.lines.some((l) => (l.discountPct ?? 0) > 0);
  const cur = (n: number) => money2(n, po.currency);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
        <Button variant="outline" asChild>
          <Link href={recordHref("purchase-orders", po.id)}>Back to the order</Link>
        </Button>
      </div>

      <article className="relative mx-auto w-full max-w-[210mm] bg-card p-8 text-foreground shadow-sm print:max-w-none print:p-0 print:text-black print:shadow-none">
        {draft ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="-rotate-30 whitespace-nowrap font-display text-6xl font-bold uppercase text-foreground/10 print:text-black/10">DRAFT — not approved</span>
          </div>
        ) : null}

        <header className="flex items-start justify-between gap-6 border-b border-border pb-4">
          <div className="text-sm">
            <p className="font-display text-xl font-semibold">{company?.name ?? "Buying company"}</p>
            {company ? <p>{company.country}</p> : null}
          </div>
          <div className="text-right text-sm">
            <h1 className="font-display text-2xl font-semibold">{jobWork ? "Work order" : "Purchase order"}</h1>
            <p className="font-mono">
              {po.number}
              {rev > 0 ? ` · Rev ${rev}` : ""}
            </p>
            <p>Order date {formatDate(po.orderDate)}</p>
            <p>Status: {poStatusLabel(po)}</p>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-6 py-4">
          <Block title="Supplier">
            <p className="font-medium">{supplier?.name ?? "Supplier not listed"}</p>
            {supplier ? <p>{supplier.country}</p> : null}
            {contact ? <p>{join(contact.name, contact.phone, contact.email)}</p> : null}
          </Block>
          <Block title="Deliver to">
            <p className="font-medium">{deliverTo?.name ?? "Delivery address not listed"}</p>
            {deliverTo ? <p>{join(deliverTo.city, deliverTo.country)}</p> : null}
          </Block>
        </div>

        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-border text-left">
              <th className="px-2 py-1.5">#</th>
              <th className="px-2 py-1.5">{jobWork ? "Item to make" : "Material"}</th>
              <th className="px-2 py-1.5 text-right">Quantity</th>
              <th className="px-2 py-1.5 text-right">Rate</th>
              {discounted ? <th className="px-2 py-1.5 text-right">Discount</th> : null}
              <th className="px-2 py-1.5 text-right">Amount</th>
              <th className="px-2 py-1.5 text-right">Tax</th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-border break-inside-avoid">
                <td className="px-2 py-1.5">{i + 1}</td>
                <td className="px-2 py-1.5">{materialLabel(m.material(l.materialId))}</td>
                <td className="px-2 py-1.5 text-right font-mono">{formatQty(l.qty, l.uom)}</td>
                <td className="px-2 py-1.5 text-right font-mono">{formatRate(l.rate, po.currency)}</td>
                {discounted ? <td className="px-2 py-1.5 text-right font-mono">{l.discountPct ? `${l.discountPct}%` : "—"}</td> : null}
                <LineAmount line={l} currency={po.currency} />
                <td className="px-2 py-1.5 text-right font-mono">{l.taxPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>

        {jobWork && po.components?.length ? (
          <section className="mt-6 flex flex-col gap-1 break-inside-avoid">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">Materials supplied by ENZI</h2>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-y border-border text-left">
                  <th className="px-2 py-1.5">Material</th>
                  <th className="px-2 py-1.5 text-right">Per unit</th>
                  <th className="px-2 py-1.5 text-right">Required</th>
                  <th className="px-2 py-1.5 text-right">Issued</th>
                </tr>
              </thead>
              <tbody>
                {po.components.map((c) => (
                  <tr key={c.materialId} className="border-b border-border">
                    <td className="px-2 py-1.5">{materialLabel(m.material(c.materialId))}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{formatQty(c.qtyPerUnit, c.uom)}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{formatQty(requiredQty(po, c), c.uom)}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{formatQty(issuedQty(po, c.materialId), c.uom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        <dl className="ml-auto mt-4 grid w-72 grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm break-inside-avoid">
          <dt>Subtotal</dt>
          <dd className="text-right font-mono">{cur(t.subtotal)}</dd>
          <dt>Charges</dt>
          <dd className="text-right font-mono">{cur(t.charges)}</dd>
          <dt>Tax</dt>
          <dd className="text-right font-mono">{cur(t.tax)}</dd>
          <dt className="border-t border-border pt-1 font-semibold">Total</dt>
          <dd className="border-t border-border pt-1 text-right font-mono font-semibold">{cur(t.total)}</dd>
          {foreign ? (
            <>
              <dt>Total in rupees</dt>
              <dd className="text-right font-mono">{money2(t.totalInr, "INR")}</dd>
              <dt>Exchange rate</dt>
              <dd className="text-right font-mono">
                1 {po.currency} = ₹{po.fxRate}
              </dd>
            </>
          ) : null}
        </dl>

        <div className="mt-6 flex flex-col gap-3">
          <Block title="Terms">
            <p>Payment terms: {po.paymentTerms || "Not stated"}</p>
            <p>Due {dues.map((d) => formatDate(d)).join(", ")}</p>
            {po.notes ? <p className="whitespace-pre-line">{po.notes}</p> : null}
          </Block>
          <Block title="Approval">
            {stamps.length ? stamps.map((s) => <p key={s}>{s}</p>) : <p>{draft ? "Not yet approved" : "No approval needed"}</p>}
          </Block>
        </div>

        <footer className="mt-12 grid grid-cols-2 gap-12 text-sm break-inside-avoid">
          <p className="border-t border-foreground pt-1 print:border-black">Prepared by</p>
          <p className="border-t border-foreground pt-1 print:border-black">Authorised signatory</p>
        </footer>
      </article>
    </div>
  );
}
