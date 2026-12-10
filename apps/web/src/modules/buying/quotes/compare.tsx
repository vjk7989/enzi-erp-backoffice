"use client";

import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  Skeleton,
  Textarea,
  formatDate,
  formatINR,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { can as canDo } from "@/src/data/permissions";
import { PageHeader } from "@/src/shell/page-header";

import { useActor } from "../requisitions/ctx";
import { awardRfq, compareQuotes, type Rfq } from "@enzi/domain/procurement/quote-request";
import { useMasters } from "../masters";
import { quoteHooks } from "./data";
import { recordHref } from "@/src/shell/links";

type Row = { id: string; kind: "line" | "total" | "lead" | "valid"; label: string; sub?: string; lineId?: string };

const rate = (currency: string, value: number) =>
  `${currency === "INR" ? "₹" : `${currency} `}${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function QuoteCompare({ id }: { id: string }) {
  const q = quoteHooks.useOne(id);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (!q.data) {
    return (
      <EmptyState
        title="We could not find that quote request."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/quotes">Back to quotes</Link>
          </Button>
        }
      />
    );
  }
  return <Loaded rfq={q.data} />;
}

function Loaded({ rfq }: { rfq: Rfq }) {
  const { supplierName } = useMasters();
  const names = (ids: string[]) => ids.map(supplierName).join(" and ");
  const router = useRouter();
  const { user, ctx } = useActor();
  const update = quoteHooks.useUpdate();
  const [note, setNote] = useState(rfq.comparisonNote ?? "");
  const cmp = compareQuotes(rfq);
  const mayAward = canDo(user, "quote.award") && rfq.status === "quotes-in";

  const award = async (supplierId: string) => {
    const r = awardRfq(rfq, supplierId, supplierName(supplierId), ctx(), note);
    if (!r.ok) {
      toast(r.error);
      return;
    }
    await update.mutateAsync({ id: rfq.id, patch: r.patch });
    if (canDo(user, "po.raise")) {
      toast(`${rfq.number} is awarded to ${supplierName(supplierId)}. A purchase order is next.`);
      router.push(`/buying/purchase-orders/new?fromQuote=${rfq.id}`);
    } else {
      toast(`${rfq.number} is awarded to ${supplierName(supplierId)}. Sourcing raises the purchase order.`);
    }
  };

  const rows: Row[] = [
    ...rfq.lines.map((l) => ({ id: l.id, kind: "line" as const, label: l.description, sub: formatQty(l.qty, l.uom), lineId: l.id })),
    { id: "total", kind: "total", label: "Total in rupees" },
    { id: "lead", kind: "lead", label: "Lead time" },
    { id: "valid", kind: "valid", label: "Prices hold until" },
  ];

  const complete = cmp.totals.filter((t) => t.totalInr !== null);
  const headline =
    rfq.quotes.length === 0
      ? "No quotes are in yet, so there is nothing to compare."
      : cmp.cheapestOverall.length === 0
        ? "No supplier has priced every line, so there is no overall winner yet."
        : cmp.cheapestOverall.length > 1
          ? `${names(cmp.cheapestOverall)} tie for the lowest total.`
          : `${supplierName(cmp.cheapestOverall[0])} is the cheapest overall at ${formatINR(complete.find((t) => t.supplierId === cmp.cheapestOverall[0])!.totalInr!)}.`;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={headline}
        subtitle={`${rfq.title} · ${rfq.number} · every price is shown in rupees so the suppliers can be compared`}
        back={{ label: rfq.number, href: recordHref("quotes", rfq.id) }}
      />
      <div className="mt-6 flex flex-col gap-6">
        <DataTable<Row>
          caption="Lowest prices are marked. A line a supplier did not quote cannot win and keeps that supplier out of the overall total."
          data={rows}
          emptyText="No quotes yet."
          columns={[
            {
              id: "what",
              header: "",
              cell: ({ row }) => (
                <div>
                  <p className="font-semibold">{row.original.label}</p>
                  {row.original.sub && <p className="font-mono text-xs text-muted-foreground">{row.original.sub}</p>}
                </div>
              ),
            },
            ...rfq.quotes.map((quote) => ({
              id: quote.supplierId,
              header: supplierName(quote.supplierId),
              meta: {
                numeric: true,
                highlight: (row: Row) =>
                  row.kind === "line"
                    ? cmp.cheapestByLine[row.lineId!]?.includes(quote.supplierId)
                    : row.kind === "total"
                      ? cmp.cheapestOverall.includes(quote.supplierId)
                      : false,
              },
              cell: ({ row }: { row: { original: Row } }) => {
                const r = row.original;
                const totals = cmp.totals.find((t) => t.supplierId === quote.supplierId)!;
                if (r.kind === "lead") return `${quote.leadTimeDays} days`;
                if (r.kind === "valid") return formatDate(quote.validUntil);
                if (r.kind === "total") {
                  if (totals.totalInr === null) return "Not every line quoted";
                  return (
                    <div>
                      {formatINR(totals.totalInr)}
                      {cmp.cheapestOverall.includes(quote.supplierId) && <p className="text-xs">Lowest total</p>}
                    </div>
                  );
                }
                const unit = quote.rates[r.lineId!];
                if (unit === undefined) return <span className="font-sans font-normal text-muted-foreground">Not quoted</span>;
                return (
                  <div>
                    {rate(quote.currency, unit)} each · {formatINR(totals.lineInr[r.lineId!])}
                    {cmp.cheapestByLine[r.lineId!]?.includes(quote.supplierId) && <p className="text-xs">Lowest on this line</p>}
                  </div>
                );
              },
            })),
          ]}
        />
        {mayAward && complete.length > 0 && (
          <section className="flex max-w-2xl flex-col gap-4">
            <Field label="Why this supplier? (kept with the request)" htmlFor="compare-note">
              <Textarea id="compare-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {complete.map((t) => (
                <ConfirmDialog
                  key={t.supplierId}
                  trigger={
                    <Button variant={t.supplierId === cmp.cheapestOverall[0] ? "primary" : "outline"}>
                      Award to {supplierName(t.supplierId)}
                    </Button>
                  }
                  title={`Award ${rfq.number} to ${supplierName(t.supplierId)}?`}
                  description={`Their quote of ${formatINR(t.totalInr!)} is chosen and the other suppliers are not asked again.${canDo(user, "po.raise") ? " A purchase order draft opens next." : ""}`}
                  confirmLabel={`Award to ${supplierName(t.supplierId)}`}
                  onConfirm={() => void award(t.supplierId)}
                />
              ))}
            </div>
          </section>
        )}
        {rfq.status === "awarded" && rfq.awardedSupplierId && (
          <p className="rounded-lg bg-muted p-4 text-sm">
            Awarded to <strong>{supplierName(rfq.awardedSupplierId)}</strong>.{rfq.comparisonNote ? ` ${rfq.comparisonNote}` : ""}
          </p>
        )}
        {!mayAward && rfq.status === "quotes-in" && (
          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            <p className="font-semibold text-foreground">You can view this but not change it.</p>
            <p>Only sourcing or the founder can award a request.</p>
          </div>
        )}
      </div>
    </>
  );
}
