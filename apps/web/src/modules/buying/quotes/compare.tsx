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
import { useRef, useState } from "react";

import { can as canDo } from "@/src/data/permissions";
import { PageHeader } from "@/src/shell/page-header";

import { useActor } from "../requisitions/ctx";
import { localToday } from "@enzi/domain/dates";
import { nextNumber } from "@enzi/domain";
import {
  awardByLine,
  awardRfq,
  compareQuotes,
  defaultPicks,
  isExpired,
  isLateQuote,
  lastPaid,
  pctVsLastPaid,
  type Rfq,
} from "@enzi/domain/procurement/quote-request";
import { useMasters } from "../masters";
import { ALL_ROWS, poHooks, poPrefix } from "../purchase-orders/data";
import { prefillFromQuote } from "../purchase-orders/prefill";
import { quoteHooks, quoteRepo } from "./data";
import { recordHref } from "@/src/shell/links";

type Row = { id: string; kind: "line" | "total" | "lead" | "terms" | "valid" | "received"; label: string; sub?: string; lineId?: string };

const vsLast = (pct: number) => (pct === 0 ? "same as last" : `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs last paid`);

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
  const m = useMasters();
  const { supplierName } = m;
  const names = (ids: string[]) => ids.map(supplierName).join(" and ");
  const router = useRouter();
  const { user, ctx } = useActor();
  const update = quoteHooks.useUpdate();
  const createPo = poHooks.useCreate();
  const { data: poData } = poHooks.useList(ALL_ROWS);
  const pos = poData?.items ?? [];
  const today = localToday();
  const [note, setNote] = useState(rfq.comparisonNote ?? "");
  const [picks, setPicks] = useState<Record<string, string>>(() => defaultPicks(rfq, today));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const cmp = compareQuotes(rfq, today);
  const mayAward = canDo(user, "quote.award") && rfq.status === "quotes-in";
  const losers = rfq.quotes.filter((q) => !Object.values(picks).includes(q.supplierId));

  /** One draft order per awarded supplier, with only that supplier's lines. */
  const busy = useRef(false);
  const awardLines = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const latest = await quoteRepo.get(rfq.id);
      if (!latest || latest.status !== "quotes-in") {
        toast("This request has already been awarded.");
        return;
      }
      await awardLinesOnce();
    } finally {
      busy.current = false;
    }
  };
  const awardLinesOnce = async () => {
    const r = awardByLine(rfq, picks, reasons, supplierName, ctx(), note, today);
    if (!r.ok) {
      toast(r.error);
      return;
    }
    const { groups, ...patch } = r.patch;
    const numbers = pos.map((p) => p.number);
    const now = new Date().toISOString();
    const poIds: string[] = [];
    for (const g of groups) {
      const prefill = prefillFromQuote(rfq, today, m.supplier(g.supplierId)?.paymentTerms, g);
      if (!prefill || prefill.lines.length === 0) continue;
      const number = nextNumber(poPrefix("co-in"), numbers);
      numbers.push(number);
      const created = await createPo.mutateAsync({
        number,
        status: "draft",
        companyId: "co-in",
        supplierId: g.supplierId,
        deliverToId: (m.locations.find((l) => l.kind === "warehouse") ?? m.locations[0])?.id ?? "",
        currency: prefill.currency ?? "INR",
        fxRate: prefill.fxRate ?? 1,
        paymentTerms: prefill.paymentTerms ?? "",
        purpose: prefill.purpose,
        ownerId: user.id,
        orderDate: today,
        lines: prefill.lines.map((l) => ({
          id: crypto.randomUUID(),
          materialId: l.materialId,
          qty: l.qty,
          uom: l.uom,
          rate: l.rate ?? 0,
          taxPct: 5,
          tolerancePct: 5,
          dueDate: l.dueDate,
          receivedQty: 0,
          invoicedQty: 0,
        })),
        charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
        notes: prefill.notes,
        history: [{ at: now, by: user.name, text: "Created the order from a quote award" }],
      });
      poIds.push(created.id);
    }
    await update.mutateAsync({ id: rfq.id, patch: { ...patch, poIds } });
    toast(`${rfq.number} is awarded. ${poIds.length} draft ${poIds.length === 1 ? "purchase order is" : "purchase orders are"} ready.`);
  };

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
    { id: "terms", kind: "terms", label: "Payment terms" },
    { id: "valid", kind: "valid", label: "Prices hold until" },
    { id: "received", kind: "received", label: "Quote received" },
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
                if (r.kind === "terms") return m.supplier(quote.supplierId)?.paymentTerms ?? "Not recorded";
                if (r.kind === "received") {
                  return (
                    <div>
                      {formatDate(quote.receivedAt)}
                      {isLateQuote(rfq, quote) && <p className="text-xs">Late (answer was due {formatDate(rfq.dueDate)})</p>}
                    </div>
                  );
                }
                if (r.kind === "valid") {
                  return (
                    <div>
                      {formatDate(quote.validUntil)}
                      {isExpired(quote, today) && <p className="text-xs font-semibold">Expired</p>}
                    </div>
                  );
                }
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
                const line = rfq.lines.find((l) => l.id === r.lineId)!;
                const paid = line.materialId ? lastPaid(pos, line.materialId) : undefined;
                const unitInr = unit * quote.fxToInr;
                const expired = isExpired(quote, today);
                return (
                  <div>
                    {rate(quote.currency, unit)} each · {formatINR(totals.lineInr[r.lineId!])}
                    {cmp.cheapestByLine[r.lineId!]?.includes(quote.supplierId) && <p className="text-xs">Lowest on this line</p>}
                    {paid && (
                      <p className="text-xs">
                        Last paid {formatINR(paid.rateInr)} · {vsLast(pctVsLastPaid(unitInr, paid.rateInr))}
                      </p>
                    )}
                    {mayAward && (
                      <label className="mt-1 flex items-center justify-end gap-2 font-sans text-xs font-normal">
                        <input
                          type="radio"
                          name={`pick-${r.lineId}`}
                          checked={picks[r.lineId!] === quote.supplierId}
                          disabled={expired}
                          onChange={() => setPicks((p) => ({ ...p, [r.lineId!]: quote.supplierId }))}
                          aria-label={`Award ${line.description} to ${supplierName(quote.supplierId)}`}
                        />
                        {expired ? "Expired" : "Award"}
                      </label>
                    )}
                  </div>
                );
              },
            })),
          ]}
        />
        {mayAward && rfq.quotes.length > 0 && (
          <section className="flex max-w-2xl flex-col gap-4">
            <Field label="Why this supplier? (kept with the request and on each order)" htmlFor="compare-note">
              <Textarea id="compare-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {losers.map((q) => (
              <Field key={q.supplierId} label={`Why not ${supplierName(q.supplierId)}? (optional)`} htmlFor={`reject-${q.supplierId}`}>
                <Textarea
                  id={`reject-${q.supplierId}`}
                  rows={2}
                  value={reasons[q.supplierId] ?? ""}
                  onChange={(e) => setReasons((r) => ({ ...r, [q.supplierId]: e.target.value }))}
                />
              </Field>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" loading={update.isPending || createPo.isPending} onClick={() => void awardLines()}>
                Award
              </Button>
              {complete
                .filter((t) => !isExpired(rfq.quotes.find((q) => q.supplierId === t.supplierId)!, today))
                .map((t) => (
                  <ConfirmDialog
                    key={t.supplierId}
                    trigger={<Button variant="outline">Award everything to {supplierName(t.supplierId)}</Button>}
                    title={`Award ${rfq.number} to ${supplierName(t.supplierId)}?`}
                    description={`Their quote of ${formatINR(t.totalInr!)} is chosen and the other suppliers are not asked again.${canDo(user, "po.raise") ? " A purchase order draft opens next." : ""}`}
                    confirmLabel={`Award everything to ${supplierName(t.supplierId)}`}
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
        {rfq.status === "awarded" && rfq.awards && !rfq.awardedSupplierId && (
          <p className="rounded-lg bg-muted p-4 text-sm">
            Awarded line by line to {names([...new Set(Object.values(rfq.awards))])}.{rfq.comparisonNote ? ` ${rfq.comparisonNote}` : ""}
          </p>
        )}
        {rfq.poIds && rfq.poIds.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {rfq.poIds.map((id) => (
              <li key={id}>
                <Link href={recordHref("purchase-orders", id)} className="text-primary-text underline">
                  {pos.find((p) => p.id === id)?.number ?? "Purchase order"}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {rfq.status === "awarded" && rfq.quotes.some((q) => q.rejectReason) && (
          <ul className="text-sm text-muted-foreground">
            {rfq.quotes.filter((q) => q.rejectReason).map((q) => (
              <li key={q.supplierId}>
                {supplierName(q.supplierId)} was not chosen: {q.rejectReason}
              </li>
            ))}
          </ul>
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
