import { localToday } from "@enzi/domain/dates";
import { tdsFor, type Tds, type TdsSectionCode } from "@enzi/domain/finance/tds";
import { billTotals } from "@enzi/domain/procurement/jobber-bill";
import { invoiceSubtotal } from "@enzi/domain/procurement/supplier-invoice";

import { invoiceRepo } from "./invoices/data";
import { jobberBillRepo } from "./jobber-bills/data";
import { poRepo } from "./purchase-orders/data";
import { supplierRepo } from "./suppliers/data";

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

/** TDS to freeze on a document being approved; undefined when none applies. */
export async function tdsAtApproval(kind: "invoice" | "jobber-bill", id: string): Promise<Tds | undefined> {
  const [invoices, bills, pos, suppliers] = await Promise.all([invoiceRepo.list(ALL), jobberBillRepo.list(ALL), poRepo.list(ALL), supplierRepo.list(ALL)]);
  // Bases are in rupees without GST. A bill carries its company; an invoice takes it from its order.
  const docs = [
    ...invoices.items.map((i) => ({
      kind: "invoice",
      id: i.id,
      supplierId: i.supplierId,
      companyId: pos.items.find((p) => p.id === i.poId)?.companyId,
      status: i.status,
      date: i.invoiceDate,
      base: Math.round(invoiceSubtotal(i)),
      tds: i.tds,
    })),
    ...bills.items.map((b) => ({
      kind: "jobber-bill",
      id: b.id,
      supplierId: b.supplierId,
      companyId: b.companyId,
      status: b.status,
      date: b.billDate,
      base: Math.round(billTotals(b).net),
      tds: b.tds,
    })),
  ];
  const doc = docs.find((d) => d.kind === kind && d.id === id);
  const supplier = suppliers.items.find((s) => s.id === doc?.supplierId);
  if (!doc?.companyId || !supplier) return undefined;
  return tdsFor({
    supplier: supplier as typeof supplier & { tdsSection?: TdsSectionCode },
    companyId: doc.companyId,
    doc,
    earlier: docs.filter((d) => d !== doc && d.supplierId === doc.supplierId && d.companyId === "co-in" && (d.status === "approved" || d.status === "paid" || d.tds !== undefined)),
    today: localToday(),
  });
}
