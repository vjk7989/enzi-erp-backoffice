import { quarterOf } from "@enzi/domain/finance/tds";

import { jobberBillHooks } from "../../buying/jobber-bills/data";
import { invoiceHooks } from "../../buying/invoices/data";
import { useMasters } from "../../buying/masters";
import { recordHref } from "@/src/shell/links";

import { journalHooks } from "../data";

const ALL = { pageSize: 10_000 } as const;

/** One row per document with TDS deducted in `quarter` (its label, or "all"), newest first, and the quarters that have rows. */
export function useTdsRows(quarter: string) {
  const invoices = invoiceHooks.useList(ALL);
  const bills = jobberBillHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const m = useMasters();
  const queries = [invoices, bills, journals];

  const docs = [
    ...(invoices.data?.items ?? []).map((i) => ({ type: "supplier-invoice", id: i.id, number: i.number, supplierId: i.supplierId, tds: i.tds, href: recordHref("invoices", i.id) })),
    ...(bills.data?.items ?? []).map((b) => ({ type: "jobber-bill", id: b.id, number: b.number, supplierId: b.supplierId, tds: b.tds, href: "/buying/jobber-bills" })),
  ];
  const all = docs
    .flatMap(({ tds, ...d }) => (tds && tds.amount > 0 ? [{ ...d, tds, quarter: quarterOf(tds.deductedOn) }] : []))
    .sort((a, b) => b.tds.deductedOn.localeCompare(a.tds.deductedOn) || b.number.localeCompare(a.number));
  const rows = all
    .filter((d) => quarter === "all" || d.quarter.label === quarter)
    .map((d) => ({
      ...d,
      deductee: m.supplierName(d.supplierId),
      pan: m.supplier(d.supplierId)?.pan,
      posted: (journals.data?.items ?? []).some((j) => j.companyId === "co-in" && j.source !== "manual" && j.source.type === d.type && j.source.id === d.id),
    }));

  return {
    rows,
    quarters: all.map((d) => d.quarter),
    isPending: m.loading || queries.some((q) => q.isPending),
    isError: queries.some((q) => q.isError),
    refetch: () => queries.forEach((q) => void q.refetch()),
  };
}
