"use client";

import type { CreditNote, TaxInvoice } from "@enzi/domain/sales/invoice";
import { registrationFor, type GstRegistration } from "@enzi/domain/sales/gst";
import { Button, DataTable, EmptyState, FilterChips, formatDate, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import { Download } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { downloadCsv, toCsv } from "@/src/modules/buying/reports/csv";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL as PLACES, locationHooks } from "@/src/modules/stock/locations/data";
import { useGstRegistrations } from "@/src/modules/settings/gstins/data";
import { STORE_SERIES, useCreditNotes, useTaxInvoices } from "./data";
import { money2 } from "./format";

type Doc = TaxInvoice | CreditNote;
const REG_ALL = "all";
const regLabel = (registrations: readonly GstRegistration[], gstin: string) => `${registrations.find((r) => r.gstin === gstin)?.state ?? ""} ${gstin}`.trim();

export function TaxInvoiceList() {
  const router = useRouter();
  const params = useSearchParams();
  const { registrations } = useGstRegistrations();
  const invoices = useTaxInvoices();
  const notes = useCreditNotes();
  const places = locationHooks.useList(PLACES).data?.items ?? [];
  const stores = places.filter((l) => l.kind === "store");
  const chip = params.get("chip") ?? "web";
  const reg = params.get("reg") ?? REG_ALL;
  const loading = invoices.isLoading || notes.isLoading;
  const empty = !loading && (invoices.data?.length ?? 0) === 0 && (notes.data?.length ?? 0) === 0;

  const gstinOfStore = (id: string) => {
    try {
      return registrationFor(id, registrations).gstin;
    } catch {
      return undefined;
    }
  };
  const inChip = (i: TaxInvoice) => (chip === "web" || chip === "business" ? i.number.includes(chip === "web" ? "-W-" : "-B-") : i.number.includes(`-${STORE_SERIES[chip]}-`) && i.supplierGstin === gstinOfStore(chip));
  const source: Doc[] = chip === "credit-notes" ? (notes.data ?? []) : (invoices.data ?? []).filter(inChip);
  const rows = source.filter((d) => reg === REG_ALL || d.supplierGstin === reg).sort((a, b) => b.number.localeCompare(a.number));
  const kind = chip === "credit-notes" ? "credit-notes" : "tax-invoices";

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (!value || value === REG_ALL || (key === "chip" && value === "web")) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    router.replace(qs ? `/selling/tax-invoices?${qs}` : "/selling/tax-invoices");
  };

  const exportCsv = () =>
    downloadCsv(
      `${kind}.csv`,
      toCsv(
        ["Number", "Date", "Customer", "Place of supply", "Taxable", "CGST", "SGST", "IGST", "Total"],
        rows.map((d) => [d.number, d.date, d.recipient.name, `${d.placeOfSupply.name} (${d.placeOfSupply.stateCode})`, d.totals.taxable, d.totals.cgst, d.totals.sgst, d.totals.igst, d.totals.total]),
      ),
    );

  const num = (pick: (d: Doc) => number) => ({ accessorFn: pick, cell: ({ getValue }: { getValue: () => unknown }) => money2(getValue() as number), meta: { numeric: true } });
  const columns = [
    { id: "number", header: "Number", accessorFn: (d: Doc) => d.number, cell: ({ row }: { row: { original: Doc } }) => <span className="font-mono text-[13px] font-semibold">{row.original.number}</span> },
    { id: "date", header: "Date", accessorFn: (d: Doc) => d.date, cell: ({ getValue }: { getValue: () => unknown }) => formatDate(getValue() as string) },
    { id: "customer", header: "Customer", accessorFn: (d: Doc) => d.recipient.name },
    { id: "place", header: "Place of supply", accessorFn: (d: Doc) => `${d.placeOfSupply.name} (${d.placeOfSupply.stateCode})` },
    { id: "taxable", header: "Taxable", ...num((d) => d.totals.taxable) },
    { id: "cgst", header: "CGST", ...num((d) => d.totals.cgst) },
    { id: "sgst", header: "SGST", ...num((d) => d.totals.sgst) },
    { id: "igst", header: "IGST", ...num((d) => d.totals.igst) },
    { id: "total", header: "Total", ...num((d) => d.totals.total) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Selling"
        title="Tax invoices"
        subtitle="Every invoice and credit note ENZI has issued. They cannot be edited."
        actions={
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
            <Download aria-hidden /> Export CSV
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <FilterChips
          aria-label="Show"
          value={chip}
          onValueChange={(v) => set("chip", v)}
          options={[
            { value: "web", label: "Web" },
            { value: "business", label: "Business" },
            ...stores.map((s) => ({ value: s.id, label: s.name })),
            { value: "credit-notes", label: "Credit notes" },
          ]}
        />
        <Select value={reg} onValueChange={(v) => set("reg", v)}>
          <SelectTrigger aria-label="GST registration" className="h-8 w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={REG_ALL}>All registrations</SelectItem>
            {registrations.map((r) => (
              <SelectItem key={r.gstin} value={r.gstin}>
                {regLabel(registrations, r.gstin)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {empty ? (
        <EmptyState title="No tax invoices yet." description="An invoice appears here when an order is packed or a sale is rung up at the till." />
      ) : (
        <DataTable
          data={rows}
          columns={columns as never}
          loading={loading}
          caption={`${rows.length} ${kind === "credit-notes" ? "credit notes" : "invoices"}, newest number first`}
          emptyText="Nothing matches. Try another group or registration."
          onRowClick={(d: Doc) => router.push(recordHref(kind, d.id))}
        />
      )}
    </div>
  );
}
