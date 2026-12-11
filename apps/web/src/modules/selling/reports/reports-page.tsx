"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { RETURN_REASON_LABELS } from "@enzi/domain/sales/customer-return";
import { Button, DataTable, Field, FilterChips, Input, formatDate, formatINR } from "@enzi/ui";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { downloadCsv, toCsv, type CsvCell } from "@/src/modules/buying/reports/csv";
import { STORE_SERIES } from "../tax-invoices/data";
import { addDays, CHANNELS, creditNoteRegister, dailySales, invoiceRegister, returnsByReason, tillRows, unshippedOrders } from "./aggregate";
import { useSellingData } from "./use-selling-data";

export const REPORTS = [
  { value: "daily-sales", label: "Daily sales summary" },
  { value: "invoices", label: "Tax invoice register" },
  { value: "credit-notes", label: "Credit-note register" },
  { value: "not-shipped", label: "Orders not shipped" },
  { value: "returns", label: "Returns by reason" },
  { value: "till", label: "Till sessions" },
];

interface Col {
  header: string;
  numeric?: boolean;
  /** How the value reads on screen; the CSV always gets the raw value. */
  show?: (v: CsvCell) => string;
}
interface Table {
  title: string;
  note?: string;
  cols: Col[];
  rows: CsvCell[][];
}

const inr = (v: CsvCell) => (v === "" ? "" : formatINR(Number(v)));
const date = (v: CsvCell) => (v === "" ? "" : formatDate(String(v)));
const channel = (key: string) => CHANNELS.find((c) => c.key === key)?.label ?? key;
const storeName = (id: string) => channel(STORE_SERIES[id] ?? id);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function SellingReportsPage() {
  const { user } = useSession();
  const d = useSellingData();
  const today = localToday();
  const asked = useSearchParams().get("report");
  const [report, setReport] = useState(REPORTS.some((r) => r.value === asked) ? (asked as string) : "daily-sales");
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const rangeInvalid = from !== "" && to !== "" && to < from;

  const table = useMemo<Table | null>(() => {
    if (rangeInvalid) return null;
    switch (report) {
      case "daily-sales":
        return {
          title: "Daily sales summary",
          note: "Rupees including GST. Net is invoices minus credit notes; pieces are invoiced minus credited.",
          cols: [{ header: "Date", show: date }, { header: "Channel" }, { header: "Gross", numeric: true, show: inr }, { header: "Credit notes", numeric: true, show: inr }, { header: "Net", numeric: true, show: inr }, { header: "Pieces", numeric: true }],
          rows: dailySales(d.invoices, d.notes, from, to).map((r) => [r.date, channel(r.channel), r.gross, r.credit, r.net, r.pieces]),
        };
      case "invoices":
        return {
          title: "Tax invoice register by GSTIN",
          note: "Credit notes appear as negative rows.",
          cols: [{ header: "GSTIN" }, { header: "Type" }, { header: "Number" }, { header: "Date", show: date }, { header: "Taxable", numeric: true, show: inr }, { header: "CGST", numeric: true, show: inr }, { header: "SGST", numeric: true, show: inr }, { header: "IGST", numeric: true, show: inr }, { header: "Total", numeric: true, show: inr }],
          rows: invoiceRegister(d.invoices, d.notes, from, to).map((r) => [r.gstin, r.kind, r.number, r.date, r.taxable, r.cgst, r.sgst, r.igst, r.total]),
        };
      case "credit-notes":
        return {
          title: "Credit-note register",
          cols: [{ header: "Credit note" }, { header: "Date", show: date }, { header: "Invoice" }, { header: "Taxable", numeric: true, show: inr }, { header: "GST", numeric: true, show: inr }, { header: "Total", numeric: true, show: inr }],
          rows: creditNoteRegister(d.notes, from, to).map((r) => [r.number, r.date, r.originalInvoiceNumber, r.taxable, r.tax, r.total]),
        };
      case "not-shipped":
        return {
          title: "Orders not shipped",
          note: "Orders paid in the period with nothing sent yet. Paid is the money and store credit taken.",
          cols: [{ header: "Order" }, { header: "Paid on", show: date }, { header: "Paid", numeric: true, show: inr }, { header: "Age (days)", numeric: true }, { header: "Waiting", numeric: true }, { header: "Reserved", numeric: true }],
          rows: unshippedOrders(d.orders, d.status, today, from, to).map((r) => [r.number, r.paidOn, r.paid, r.ageDays, r.waiting, r.reserved]),
        };
      case "returns": {
        const price = new Map(d.orders.flatMap((o) => o.lines.map((l) => [`${o.id}|${l.skuId}`, l.unitPrice] as const)));
        return {
          title: "Returns by reason",
          note: "Returns made in the period, declined ones left out. Value is at the order's prices.",
          cols: [{ header: "Type" }, { header: "Reason" }, { header: "Pieces", numeric: true }, { header: "Value", numeric: true, show: inr }],
          rows: returnsByReason(d.returns, (o, s) => price.get(`${o}|${s}`) ?? 0, from, to).map((r) => [cap(r.type), RETURN_REASON_LABELS[r.reason], r.pieces, r.value]),
        };
      }
      default:
        return {
          title: "Till sessions",
          note: "Sessions opened in the period. Amounts add all tender methods and appear once the till is closed.",
          cols: [{ header: "Store" }, { header: "Date", show: date }, { header: "Expected", numeric: true, show: inr }, { header: "Counted", numeric: true, show: inr }, { header: "Difference", numeric: true, show: inr }, { header: "Status" }],
          rows: tillRows(d.sessions, from, to).map((r) => [storeName(r.storeId), r.date, r.expected, r.counted, r.difference, cap(r.status)]),
        };
    }
  }, [report, from, to, rangeInvalid, today, d.invoices, d.notes, d.orders, d.status, d.returns, d.sessions]);

  const columns: ComponentProps<typeof DataTable<CsvCell[]>>["columns"] = (table?.cols ?? []).map((c, i) => ({
    id: `c${i}`,
    header: c.header,
    accessorFn: (r: CsvCell[]) => r[i],
    meta: { numeric: c.numeric },
    cell: ({ getValue }: { getValue: () => unknown }) => {
      const v = getValue() as CsvCell;
      return c.show ? c.show(v) : String(v);
    },
  }));

  const exportCsv = () => {
    if (table) downloadCsv(`selling-${report}-${from}-${to}.csv`, toCsv(table.cols.map((c) => c.header), table.rows));
  };

  if (!canSee(user, "selling")) return <AccessDenied area="Selling" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Selling"
        title="Sales reports"
        subtitle="Pick a report and a period, and download what you see."
        actions={
          table && table.rows.length > 0 && (
            <Button variant="outline" onClick={exportCsv}>
              Download as CSV
            </Button>
          )
        }
      />
      <FilterChips aria-label="Report" options={REPORTS} value={report} onValueChange={setReport} />
      <div className="flex flex-wrap items-end gap-4">
        <Field label="From" htmlFor="selrep-from">
          <Input id="selrep-from" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </Field>
        <Field label="To" htmlFor="selrep-to" error={rangeInvalid ? "The end date is before the start date." : undefined}>
          <Input id="selrep-to" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </Field>
      </div>
      {table ? (
        <section aria-labelledby="selrep-title" className="flex flex-col gap-2">
          <h2 id="selrep-title" className="font-display text-base font-semibold">
            {table.title}
          </h2>
          {table.note && <p className="text-xs text-muted-foreground">{table.note}</p>}
          <DataTable data={table.rows} columns={columns} caption={`${table.rows.length} ${table.rows.length === 1 ? "row" : "rows"}`} loading={d.loading} emptyText="Nothing in this period." />
        </section>
      ) : null}
    </div>
  );
}
