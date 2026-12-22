"use client";

import { localToday } from "@enzi/domain/dates";
import { trialBalance } from "@enzi/domain/finance/journal";
import { fromMinor } from "@enzi/domain/finance/money";
import { gstByRateHsn, gstCheck, type GstSums } from "@enzi/domain/sales/gst-summary";
import { Button, Card, ErrorState, Field, Input, SelectFilter, SimpleTable, Skeleton } from "@enzi/ui";
import { useState } from "react";

import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useCreditNotes, useTaxInvoices } from "../../selling/tax-invoices/data";
import { money2 } from "../../selling/tax-invoices/format";
import { useGstRegistrations } from "../../settings/gstins/data";
import { useChart } from "../chart/data";
import { journalHooks } from "../data";

const ALL = { pageSize: 10_000 } as const;
/** GST is India's tax: the check reads the Indian book. */
const COMPANY = "co-in";

const monthRange = (today: string) => {
  const [y, m] = today.split("-").map(Number);
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` };
};

const COLUMNS = [
  { key: "gstin", header: "GSTIN" },
  { key: "rate", header: "Rate %", align: "right" as const },
  { key: "hsn", header: "HSN" },
  { key: "qty", header: "Qty", align: "right" as const },
  { key: "taxable", header: "Taxable", align: "right" as const },
  { key: "cgst", header: "CGST", align: "right" as const },
  { key: "sgst", header: "SGST", align: "right" as const },
  { key: "igst", header: "IGST", align: "right" as const },
  { key: "total", header: "Total", align: "right" as const },
];
const shown = (s: GstSums) => ({ qty: s.qty, taxable: money2(s.taxable), cgst: money2(s.cgst), sgst: money2(s.sgst), igst: money2(s.igst), total: money2(s.total) });
const inr = (paise: number) => money2(fromMinor(paise, "INR"));

export function GstSummaryReport() {
  const { chart, isPending: chartPending } = useChart();
  const journals = journalHooks.useList(ALL);
  const invoices = useTaxInvoices();
  const notes = useCreditNotes();
  const { registrations, isPending: registrationsPending } = useGstRegistrations();
  const [range, setRange] = useState(() => monthRange(localToday()));
  const [gstin, setGstin] = useState("all");
  if (journals.isError || invoices.isError || notes.isError) {
    return <ErrorState message="The GST summary could not be loaded." onRetry={() => void Promise.all([journals.refetch(), invoices.refetch(), notes.refetch()])} />;
  }
  if (chartPending || registrationsPending || journals.isPending || invoices.isPending || notes.isPending) return <Skeleton className="h-40 w-full" aria-busy />;

  const { from, to } = range;
  const all = gstByRateHsn(invoices.data, notes.data, range);
  const { rows, totals } = gstin === "all" ? all : gstByRateHsn(invoices.data, notes.data, { ...range, gstin });
  // The ledger carries no GSTIN, so the check always covers every registration.
  const check = gstCheck(all.rows, trialBalance(journals.data.items, { companyId: COMPANY, from, to }, chart));

  const download = () =>
    downloadCsv(
      `GST-${from}-${to}.csv`,
      toCsv(
        COLUMNS.map((c) => c.header),
        rows.map((r) => [r.gstin, r.rate, r.hsn, r.qty, r.taxable, r.cgst, r.sgst, r.igst, r.total]),
      ),
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-4">
        <SelectFilter label="GSTIN" allLabel="All GSTINs" options={registrations.map((r) => ({ value: r.gstin, label: `${r.state} ${r.gstin}` }))} value={gstin} onValueChange={setGstin} />
        <Field label="From" htmlFor="gst-from">
          <Input id="gst-from" type="date" value={from} onChange={(e) => setRange({ from: e.target.value, to })} />
        </Field>
        <Field label="To" htmlFor="gst-to">
          <Input id="gst-to" type="date" value={to} onChange={(e) => setRange({ from, to: e.target.value })} />
        </Field>
        <Button variant="outline" disabled={!rows.length} onClick={download}>Download CSV</Button>
      </div>
      <p className="text-sm text-muted-foreground">Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal.</p>
      {rows.length ? (
        <SimpleTable
          caption="GST by rate and HSN"
          columns={COLUMNS}
          rows={rows.map((r) => ({ gstin: r.gstin, rate: r.rate, hsn: r.hsn, ...shown(r) }))}
          footer={[{ gstin: "Total", ...shown(totals) }]}
        />
      ) : (
        <p className="text-sm">No tax invoices or credit notes in this range.</p>
      )}
      <Card className="flex flex-col gap-3 p-5" aria-label="GST check">
        <h2 className="font-display text-lg font-semibold">Check against the ledger (INR, all GSTINs)</h2>
        <dl className="grid grid-cols-[1fr_auto] gap-1 text-sm">
          <dt>Output tax from documents</dt>
          <dd className="text-right tabular-nums">{inr(check.documents)}</dd>
          <dt>Output tax in ledger</dt>
          <dd className="text-right tabular-nums">{inr(check.ledger)}</dd>
          <dt>Difference</dt>
          <dd className="text-right tabular-nums">{inr(check.difference)}</dd>
          <dt>Input tax in ledger</dt>
          <dd className="text-right tabular-nums">{inr(check.input)}</dd>
          <dt>Net payable (indicative)</dt>
          <dd className="text-right tabular-nums">{inr(check.netPayable)}</dd>
        </dl>
      </Card>
    </div>
  );
}
