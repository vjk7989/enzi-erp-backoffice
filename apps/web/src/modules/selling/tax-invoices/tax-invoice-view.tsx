"use client";

import { Button, EmptyState, formatDate, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { taxInvoicePrintHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useCreditNote, useTaxInvoice } from "./data";
import { money2 } from "./format";

const BACK = "/selling/tax-invoices";

/** One invoice or credit note, read only. */
export function TaxInvoiceView({ id, credit = false }: { id: string; credit?: boolean }) {
  const inv = useTaxInvoice(credit ? undefined : id);
  const note = useCreditNote(credit ? id : undefined);
  const q = credit ? note : inv;
  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  const doc = q.data;
  if (!doc) {
    return (
      <EmptyState
        title={`We can't find that ${credit ? "credit note" : "tax invoice"}.`}
        description="The link may be out of date."
        action={
          <Button asChild variant="outline">
            <Link href={BACK}>Back to tax invoices</Link>
          </Button>
        }
      />
    );
  }
  const original = "originalInvoiceNumber" in doc ? doc : undefined;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={credit ? "Credit note" : "Tax invoice"}
        title={doc.number}
        subtitle={`${formatDate(doc.date)} · ${doc.recipient.name} · ${doc.placeOfSupply.name} (${doc.placeOfSupply.stateCode})`}
        back={{ label: "Tax invoices", href: BACK }}
        actions={
          <Button asChild variant="outline">
            <Link href={credit ? `/selling/credit-notes/print?id=${encodeURIComponent(doc.id)}` : taxInvoicePrintHref(doc.id)}>Print</Link>
          </Button>
        }
      />
      {original ? (
        <p className="text-sm">
          Corrects invoice <span className="font-mono">{original.originalInvoiceNumber}</span> of {formatDate(original.originalInvoiceDate)}
        </p>
      ) : null}
      <p className="text-sm">
        Issued by GSTIN <span className="font-mono">{doc.supplierGstin}</span>, {doc.supplierAddress}
      </p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-border text-left">
            {["Item", "HSN", "Qty", "Taxable", "Rate", "CGST", "SGST", "IGST", "Total"].map((h, i) => (
              <th key={h} className={`px-2 py-1.5 ${i > 1 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i} className="border-b border-border">
              <td className="px-2 py-1.5">{l.description}</td>
              <td className="px-2 py-1.5 font-mono">{l.hsn}</td>
              <td className="px-2 py-1.5 text-right font-mono">{l.qty}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money2(l.taxable)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{l.rate}%</td>
              <td className="px-2 py-1.5 text-right font-mono">{money2(l.cgst)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money2(l.sgst)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money2(l.igst)}</td>
              <td className="px-2 py-1.5 text-right font-mono">{money2(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto grid w-72 grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt>Taxable</dt>
        <dd className="text-right font-mono">{money2(doc.totals.taxable)}</dd>
        <dt>CGST</dt>
        <dd className="text-right font-mono">{money2(doc.totals.cgst)}</dd>
        <dt>SGST</dt>
        <dd className="text-right font-mono">{money2(doc.totals.sgst)}</dd>
        <dt>IGST</dt>
        <dd className="text-right font-mono">{money2(doc.totals.igst)}</dd>
        <dt className="border-t border-border pt-1 font-semibold">Total</dt>
        <dd className="border-t border-border pt-1 text-right font-mono font-semibold">{money2(doc.totals.total)}</dd>
      </dl>
    </div>
  );
}
