"use client";

import { POS_REF } from "@enzi/domain/sales/pos-sale";
import { Button, EmptyState, formatDateTime, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref, taxInvoicePrintHref } from "@/src/shell/links";
import { bundleHooks } from "@/src/modules/stock/bundles/data";
import { locationHooks } from "@/src/modules/stock/locations/data";
import { skuLabel, stylesHooks, ALL as STYLES } from "@/src/modules/stock/styles/data";
import { pointsHooks, ALL as ALL_ROWS } from "../customers/data";
import { customerReturnHooks } from "../customer-returns/data";
import { ALL as ALL_PROMOS, promotionHooks } from "../promotions/data";
import { useCreditNotes, useTaxInvoices } from "../tax-invoices/data";
import { canSellAt, saleHooks } from "./data";
import { ReturnDialog } from "./return-dialog";
import { returnedQtyOf } from "./returns";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const METHOD = { cash: "Cash", card: "Card", upi: "UPI", "store-credit": "Store credit", points: "Points" } as const;

/** The receipt of one till sale, read only. */
export function SaleView({ id }: { id: string }) {
  const { data: sale, isLoading } = saleHooks.useOne(id);
  const { data: places } = locationHooks.useList(ALL_ROWS);
  const { data: styles } = stylesHooks.useList(STYLES);
  const { data: invoices } = useTaxInvoices();
  const { data: pts } = pointsHooks.useList(ALL_ROWS);
  const { data: returns } = customerReturnHooks.useList(ALL_ROWS);
  const { data: notes } = useCreditNotes();
  const { data: promos } = promotionHooks.useList(ALL_PROMOS);
  const { data: bundles } = bundleHooks.useList(ALL_ROWS);
  const { user, can } = useSession();
  const [returning, setReturning] = useState(false);

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (!sale) {
    return (
      <EmptyState
        title="We can't find that sale."
        description="The link may be out of date."
        action={
          <Button asChild variant="outline">
            <Link href="/selling/till">Back to the till</Link>
          </Button>
        }
      />
    );
  }
  const store = places?.items.find((l) => l.id === sale.storeId)?.name ?? sale.storeId;
  const invoice = invoices?.find((i) => i.refType === POS_REF && i.refId === sale.number);
  const earned = (pts?.items ?? []).filter((p) => p.ref === sale.number && p.kind === "earn").reduce((s, p) => s + p.points, 0);
  const mine = (returns?.items ?? []).filter((r) => r.orderId === sale.id);
  const canReturn = canSellAt(user, can, sale.storeId) && sale.lines.some((l) => l.qty > (returnedQtyOf(sale.id, mine).get(l.skuId) ?? 0));
  const total = sale.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const saved = Math.round(sale.lines.reduce((s, l) => s + ((l.listPrice ?? l.unitPrice) - l.unitPrice) * l.qty, 0) * 100) / 100;
  const bundleName = (id: string) => bundles?.items.find((b) => b.id === id)?.name ?? "a bundle";
  const offerName = (id?: string) => promos?.items.find((p) => p.id === id)?.name ?? "Offer";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Receipt"
        title={sale.number}
        subtitle={`${store} · ${formatDateTime(sale.at)}`}
        back={{ label: "Till", href: "/selling/till" }}
        actions={
          <>
            {canReturn && <Button onClick={() => setReturning(true)}>Return items</Button>}
            <Button variant="outline" onClick={() => window.print()}>Print receipt</Button>
          </>
        }
      />
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-border text-left">
            <th className="px-2 py-1.5">Item</th>
            <th className="px-2 py-1.5 text-right">Qty</th>
            <th className="px-2 py-1.5 text-right">Price</th>
            <th className="px-2 py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l) => (
            <tr key={l.skuId} className="border-b border-border">
              <td className="px-2 py-1.5">{skuLabel(l.skuId, styles?.items ?? [])}{l.bundleId && ` · in ${bundleName(l.bundleId)}`}</td>
              <td className="px-2 py-1.5 text-right">{l.qty}</td>
              <td className="px-2 py-1.5 text-right">
                {l.listPrice !== undefined && l.listPrice !== l.unitPrice && (
                  <>
                    <s className="text-muted-foreground">MRP {money(l.listPrice)}</s>{" "}
                  </>
                )}
                {money(l.unitPrice)}
                {l.promotionId && <span className="block text-xs text-muted-foreground">{offerName(l.promotionId)}</span>}
              </td>
              <td className="px-2 py-1.5 text-right">{money(l.unitPrice * l.qty)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="px-2 py-1.5" colSpan={3}>
              Total
            </td>
            <td className="px-2 py-1.5 text-right">{money(total)}</td>
          </tr>
          {saved > 0 && (
            <tr>
              <td className="px-2 py-1.5" colSpan={3}>
                You saved
              </td>
              <td className="px-2 py-1.5 text-right">{money(saved)}</td>
            </tr>
          )}
        </tfoot>
      </table>
      <section aria-label="Payment" className="flex flex-col gap-1 text-sm">
        {sale.tenders.map((t) => (
          <p key={t.method}>
            {METHOD[t.method]}: {money(t.amount)}
            {t.method === "card" ? " · Approved (demo)" : ""}
            {t.method === "upi" && t.ref ? ` · Ref ${t.ref} (demo)` : ""}
          </p>
        ))}
        <p>Change given: {money(sale.changeGiven)}</p>
        <p>Points earned: {earned}</p>
        <p>
          Tax invoice:{" "}
          {invoice ? (
            <Link href={taxInvoicePrintHref(invoice.id)} className="font-mono text-primary-text underline">
              {invoice.number}
            </Link>
          ) : (
            "not issued"
          )}
        </p>
      </section>
      {mine.length > 0 && (
        <section aria-label="Returns" className="flex flex-col gap-1 text-sm">
          <h2 className="font-display text-base font-semibold">Returns</h2>
          {mine.map((r) => {
            const note = (notes ?? []).find((c) => c.id === r.creditNoteId);
            return (
              <p key={r.id}>
                {formatDateTime(r.createdAt)} · {r.lines.map((l) => `${l.qty} × ${skuLabel(l.skuId, styles?.items ?? [])}`).join(", ")} · refunded {money(r.refund?.amount ?? 0)} as store credit
                {note && (
                  <>
                    {" · Credit note: "}
                    <Link href={recordHref("credit-notes", note.id)} className="font-mono text-primary-text underline">
                      {note.number}
                    </Link>
                  </>
                )}
              </p>
            );
          })}
        </section>
      )}
      {returning && <ReturnDialog sale={sale} open onOpenChange={setReturning} />}
    </div>
  );
}
