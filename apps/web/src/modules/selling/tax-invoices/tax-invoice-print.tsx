"use client";

import { Button, EmptyState, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { formatDay } from "@/src/modules/buying/contracts/format";
import { useGstRegistrations } from "@/src/modules/settings/gstins/data";
import { recordHref } from "@/src/shell/links";
import { ALL, businessOrderHooks } from "../business-orders/data";
import { useCreditNote, useTaxInvoice } from "./data";
import { money2 } from "./format";

/** A tax invoice (Rule 46) or, with `credit`, a credit note (Rule 53) that also cites its invoice. */
export function TaxInvoicePrint({ id, credit = false }: { id: string; credit?: boolean }) {
  const { registrations } = useGstRegistrations();
  const invoice = useTaxInvoice(credit ? undefined : id);
  const note = useCreditNote(credit ? id : undefined);
  const { data: inv, isLoading } = credit ? note : invoice;
  const { data: orders } = businessOrderHooks.useList(ALL);
  const title = credit ? "Credit note" : "Tax invoice";
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (!inv) {
    return (
      <EmptyState
        title={`We can't find that ${title.toLowerCase()}.`}
        description="The link may be out of date."
        action={
          <Button asChild variant="outline">
            <Link href="/selling/tax-invoices">Back to tax invoices</Link>
          </Button>
        }
      />
    );
  }
  const legalName = registrations.find((r) => r.gstin === inv.supplierGstin)?.legalName ?? "ENZI Apparel";
  const dueOn = "dueOn" in inv ? inv.dueOn : undefined;
  const deliveredTo = "deliveredTo" in inv ? inv.deliveredTo : undefined;
  const poRef = orders?.items.find((o) => o.deliveries.some((d) => d.invoiceId === inv.id))?.poRef;
  const th = "px-2 py-1.5 text-right";
  const td = "px-2 py-1.5 text-right font-mono";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 print:hidden">
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
        <Button variant="outline" asChild>
          <Link href={recordHref(credit ? "credit-notes" : "tax-invoices", inv.id)}>Back to the {credit ? "credit note" : "invoice"}</Link>
        </Button>
      </div>
      <article className="mx-auto w-full max-w-[210mm] bg-card p-8 text-foreground shadow-sm print:max-w-none print:p-0 print:text-black print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b border-border pb-4">
          <div className="text-sm">
            <p className="font-display text-xl font-semibold">{legalName}</p>
            <p>{inv.supplierAddress}</p>
            <p>
              GSTIN <span className="font-mono">{inv.supplierGstin}</span>
            </p>
          </div>
          <div className="text-right text-sm">
            <h1 className="font-display text-2xl font-semibold">{title} (demo – adviser confirms)</h1>
            <p className="font-mono">{inv.number}</p>
            <p>Date {formatDay(inv.date)}</p>
            {dueOn && <p>Due date {formatDay(dueOn)}</p>}
            {poRef && <p>Buyer&apos;s order number {poRef}</p>}
            {"originalInvoiceNumber" in inv ? (
              <p>
                Against invoice <span className="font-mono">{inv.originalInvoiceNumber}</span> dated {formatDay(inv.originalInvoiceDate)}
              </p>
            ) : null}
          </div>
        </header>
        <div className="grid grid-cols-2 gap-6 py-4 text-sm">
          <section>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">Billed to</h2>
            <p className="font-medium">{inv.recipient.name}</p>
            <p>{inv.recipient.address}</p>
            {inv.recipient.gstin ? (
              <p>
                GSTIN <span className="font-mono">{inv.recipient.gstin}</span>
              </p>
            ) : null}
            {deliveredTo && (
              <>
                <h2 className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">Delivered to</h2>
                <p>{deliveredTo}</p>
              </>
            )}
          </section>
          <section>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground print:text-black">Place of supply</h2>
            <p className="font-medium">
              {inv.placeOfSupply.name} ({inv.placeOfSupply.stateCode})
            </p>
            <p>Reverse charge: No</p>
          </section>
        </div>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-border text-left">
              <th className="px-2 py-1.5">Item</th>
              <th className="px-2 py-1.5">HSN</th>
              <th className={th}>Qty</th>
              <th className={th}>Taxable</th>
              <th className={th}>Rate</th>
              <th className={th}>CGST</th>
              <th className={th}>SGST</th>
              <th className={th}>IGST</th>
              <th className={th}>Total</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i} className="border-b border-border break-inside-avoid">
                <td className="px-2 py-1.5">{l.description}</td>
                <td className="px-2 py-1.5 font-mono">{l.hsn}</td>
                <td className={td}>{l.qty}</td>
                <td className={td}>{money2(l.taxable)}</td>
                <td className={td}>{l.rate}%</td>
                <td className={td}>{money2(l.cgst)}</td>
                <td className={td}>{money2(l.sgst)}</td>
                <td className={td}>{money2(l.igst)}</td>
                <td className={td}>{money2(l.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="px-2 py-1.5" colSpan={3}>
                Total
              </td>
              <td className={td}>{money2(inv.totals.taxable)}</td>
              <td className={td} />
              <td className={td}>{money2(inv.totals.cgst)}</td>
              <td className={td}>{money2(inv.totals.sgst)}</td>
              <td className={td}>{money2(inv.totals.igst)}</td>
              <td className={td}>{money2(inv.totals.total)}</td>
            </tr>
          </tfoot>
        </table>
        <footer className="mt-12 grid grid-cols-2 gap-12 text-sm break-inside-avoid">
          <p />
          <p className="border-t border-foreground pt-1 print:border-black">Authorised signatory</p>
        </footer>
      </article>
    </div>
  );
}
