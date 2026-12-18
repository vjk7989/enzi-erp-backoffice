"use client";

import { canSee } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { PO_STATUS_LABELS, poTotals } from "@enzi/domain/procurement/purchase-order";
import {
  Button,
  DataTable,
  Field,
  FilterChips,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatDate,
  formatINR,
} from "@enzi/ui";
import { useMemo, useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { ALL_ROWS, poHooks } from "../purchase-orders/data";
import { useMasters, userName } from "../masters";
import { INVOICE_LABELS, invoiceHooks } from "../invoices/data";
import { receiptHooks } from "../receipts/data";
import { RETURN_TYPE_LABELS } from "@enzi/domain/procurement/return-note";
import { statusLabel as returnStatusLabel } from "../returns/ui";
import { returnHooks } from "../returns/data";
import {
  filterPos,
  invoiceRegister,
  latePos,
  poStatusSummary,
  poTracking,
  returnsRegister,
  receiptRegister,
  spendByKind,
  spendBySupplier,
  scorecardRows,
  type ReportFilter,
} from "./aggregate";
import { downloadCsv, toCsv, type CsvCell } from "./csv";

const REPORTS = [
  { value: "status", label: "Purchase order status" },
  { value: "late", label: "Late orders" },
  { value: "receipts", label: "Receipts" },
  { value: "invoices", label: "Supplier invoices" },
  { value: "performance", label: "Supplier performance" },
  { value: "spend", label: "Spend" },
  { value: "tracking", label: "PO tracking" },
  { value: "returns", label: "Returns register" },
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

const inr = (v: CsvCell) => formatINR(Number(v));
const pct = (v: CsvCell) => (v === "" ? "–" : `${v}%`);
const date = (v: CsvCell) => formatDate(String(v));

export function ReportsPage() {
  const { user } = useSession();
  const m = useMasters();
  const { data: poData, isLoading: poLoading } = poHooks.useList(ALL_ROWS);
  const { data: rcData, isLoading: rcLoading } = receiptHooks.useList(ALL_ROWS);
  const { data: invData, isLoading: invLoading } = invoiceHooks.useList(ALL_ROWS);
  const { data: retData, isLoading: retLoading } = returnHooks.useList(ALL_ROWS);

  const today = localToday();
  const year = today.slice(0, 4);
  const [report, setReport] = useState("status");
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [companyId, setCompanyId] = useState("");

  const rangeInvalid = from !== "" && to !== "" && to < from;

  const table = useMemo<Table | null>(() => {
    if (rangeInvalid) return null;
    const pos = poData?.items ?? [];
    const receipts = rcData?.items ?? [];
    const f: ReportFilter = { from, to, companyId };
    const inPeriod = filterPos(pos, f);
    const supplier = (id: string) => m.supplier(id)?.name ?? "Unknown supplier";

    switch (report) {
      case "status":
        return {
          title: "Purchase orders by status",
          cols: [{ header: "Status" }, { header: "Orders", numeric: true }, { header: "Value", numeric: true, show: inr }],
          rows: poStatusSummary(inPeriod).map((r) => [PO_STATUS_LABELS[r.status], r.count, r.valueInr]),
        };
      case "late":
        return {
          title: "Late purchase orders",
          note: "As of today. The date range does not apply.",
          cols: [
            { header: "Order" },
            { header: "Supplier" },
            { header: "Owner" },
            { header: "Days late", numeric: true },
            { header: "Value", numeric: true, show: inr },
          ],
          rows: latePos(pos, today, companyId).map(({ po, daysLate }) => [
            po.number,
            supplier(po.supplierId),
            userName(po.ownerId),
            daysLate,
            poTotals(po).totalInr,
          ]),
        };
      case "receipts":
        return {
          title: "Receipts register",
          note: "Posted receipts only.",
          cols: [
            { header: "Receipt" },
            { header: "Received on", show: date },
            { header: "Order" },
            { header: "Supplier" },
            { header: "Received at" },
            { header: "Received by" },
          ],
          rows: receiptRegister(receipts, pos, f).map(({ receipt, po }) => [
            receipt.number,
            receipt.receivedOn,
            po?.number ?? "",
            po ? supplier(po.supplierId) : "",
            m.location(receipt.locationId)?.name ?? "",
            receipt.receivedBy,
          ]),
        };
      case "invoices":
        return {
          title: "Supplier invoice register",
          note: "Invoices dated in the range. Difference is what the supplier over-billed against the order and the delivery.",
          cols: [
            { header: "Invoice" },
            { header: "Invoice date", show: date },
            { header: "Supplier" },
            { header: "Order" },
            { header: "Status" },
            { header: "Billed", numeric: true, show: inr },
            { header: "Difference", numeric: true, show: inr },
          ],
          rows: invoiceRegister(invData?.items ?? [], pos, f).map(({ invoice, po, billedInr, differenceInr }) => [
            invoice.supplierRef,
            invoice.invoiceDate,
            supplier(invoice.supplierId),
            po?.number ?? "",
            INVOICE_LABELS[invoice.status],
            billedInr,
            differenceInr,
          ]),
        };
      case "performance":
        return {
          title: "Supplier performance",
          note: "Orders placed in the range. An order not yet due is not counted as late or short. Standing: Watch below 80 % on time, 90 % QC pass, or above 5 % claims (demo targets).",
          cols: [
            { header: "Supplier" },
            { header: "Orders", numeric: true },
            { header: "On time", numeric: true, show: pct },
            { header: "Short", numeric: true, show: pct },
            { header: "QC pass", numeric: true, show: pct },
            { header: "Claims", numeric: true, show: pct },
            { header: "Lead-time variance (days)", numeric: true, show: (v) => (v === "" ? "–" : String(v)) },
            { header: "Standing" },
            { header: "Spend", numeric: true, show: inr },
          ],
          rows: scorecardRows(inPeriod, receipts, retData?.items ?? [], today).map((r) => [
            supplier(r.supplierId),
            r.orders,
            r.onTimePct ?? "",
            r.shortPct ?? "",
            r.qcPassPct ?? "",
            r.claimPct ?? "",
            r.leadVarianceDays ?? "",
            r.standing,
            r.spendInr,
          ]),
        };
      case "spend":
        return {
          title: "Spend",
          note: "Orders that are not drafts or cancelled, in rupees at each order's own rate. Freight and other charges are in the supplier rows, not split across kinds.",
          cols: [{ header: "By" }, { header: "Name" }, { header: "Spend", numeric: true, show: inr }],
          rows: [
            ...spendBySupplier(inPeriod).map((r) => ["Supplier", supplier(r.key), r.spendInr]),
            ...spendByKind(inPeriod, m.material).map((r) => ["Material kind", r.key, r.spendInr]),
          ],
        };
      case "tracking":
        return {
          title: "PO tracking",
          note: "Orders placed in the range that are not drafts or cancelled. Pending is ordered minus received minus cancelled.",
          cols: [
            { header: "Order" },
            { header: "Supplier" },
            { header: "Material" },
            { header: "Ordered", numeric: true },
            { header: "Received", numeric: true },
            { header: "Cancelled", numeric: true },
            { header: "Pending", numeric: true },
            { header: "Due", show: date },
            { header: "Late" },
          ],
          rows: poTracking(pos, today, f).map((r) => [
            r.po.number,
            supplier(r.po.supplierId),
            m.materialLabel(r.materialId),
            r.ordered,
            r.received,
            r.cancelled,
            r.pending,
            r.dueDate,
            r.late ? "Late" : "",
          ]),
        };
      case "returns":
        return {
          title: "Returns register",
          note: "Debit notes, credit note requests and goods returns raised in the range. Age is days since raised.",
          cols: [
            { header: "Note" },
            { header: "Type" },
            { header: "Supplier" },
            { header: "Order" },
            { header: "Amount", numeric: true, show: inr },
            { header: "Status" },
            { header: "Age in days", numeric: true },
          ],
          rows: returnsRegister(retData?.items ?? [], pos, today, f).map(({ note, po, amountInr, ageDays }) => [
            note.number,
            RETURN_TYPE_LABELS[note.type],
            supplier(note.supplierId),
            po?.number ?? "",
            amountInr,
            returnStatusLabel(note.status),
            ageDays,
          ]),
        };
      default:
        return null;
    }
  }, [report, rangeInvalid, from, to, companyId, poData, rcData, invData, retData, m.suppliers, m.materials, m.locations, today]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (!table) return;
    downloadCsv(`${report}-${from}-to-${to}.csv`, toCsv(table.cols.map((c) => c.header), table.rows));
  };

  // Reports (and their CSV) are for the roles whose menu includes Reports.
  if (!canSee(user, "reports")) return <AccessDenied area="Reports" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Reports"
        subtitle="Pick a report, set the period and the company, and download what you see."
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
        <Field label="From" htmlFor="rep-from">
          <Input id="rep-from" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </Field>
        <Field label="To" htmlFor="rep-to" error={rangeInvalid ? "The end date is before the start date." : undefined}>
          <Input id="rep-to" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </Field>
        <Field label="Buying company" htmlFor="rep-company">
          <Select value={companyId || "all"} onValueChange={(v) => setCompanyId(v === "all" ? "" : v)}>
            <SelectTrigger id="rep-company" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Both companies</SelectItem>
              {m.companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {table ? (
        <section aria-labelledby="rep-title" className="flex flex-col gap-2">
          <h2 id="rep-title" className="font-display text-base font-semibold">
            {table.title}
          </h2>
          {table.note && <p className="text-xs text-muted-foreground">{table.note}</p>}
          <DataTable
            data={table.rows}
            columns={columns}
            caption={`${table.rows.length} ${table.rows.length === 1 ? "row" : "rows"}`}
            loading={poLoading || rcLoading || invLoading || retLoading || m.loading}
            emptyText="Nothing matches this period and company."
          />
        </section>
      ) : null}
    </div>
  );
}
