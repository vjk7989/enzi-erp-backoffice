import { countedInvoices, invoicedByLine, matchInvoice, rejectInvoice, runMatch, SupplierInvoiceSchema, type InvoiceStatus, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addHistory } from "@enzi/domain/procurement/purchase-order";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/invoices.json";
import { poRepo } from "../purchase-orders/data";

export const invoiceRepo = createLocalRepository<SupplierInvoice>({
  name: "supplier-invoices",
  schema: SupplierInvoiceSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "inv",
});
export const invoiceHooks = createEntityHooks("supplier-invoices", invoiceRepo);

export const INVOICE_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  matched: "Matched",
  difference: "Difference to resolve",
  approved: "Approved",
  paid: "Paid",
  "on-hold": "On hold",
  rejected: "Rejected",
};

/** An order line's "invoiced" figure is what all its invoices bill; call after an invoice is saved. */
export async function syncPoInvoiced(poId: string): Promise<void> {
  const po = await poRepo.get(poId);
  if (!po) return;
  const billed = invoicedByLine((await invoiceRepo.list({ pageSize: 10_000, filters: { poId } })).items);
  await poRepo.update(poId, { lines: po.lines.map((l) => ({ ...l, invoicedQty: billed[l.id] ?? 0 })) });
}

/**
 * Rejects the latest stored invoice, takes it off the order's billed quantity and matches the order's other matched or
 * differing invoices again. Returns a sentence when it did not happen.
 */
export async function rejectInvoiceNow(id: string, reason: string, ctx: Ctx): Promise<string | undefined> {
  const invoice = await invoiceRepo.get(id);
  if (!invoice) return "We can't find that invoice.";
  const rejected = rejectInvoice(invoice, reason, ctx);
  if (!rejected.ok) return rejected.error;
  await invoiceRepo.update(id, rejected.patch);
  await syncPoInvoiced(invoice.poId);
  const po = await poRepo.get(invoice.poId);
  if (!po) return undefined;
  const all = (await invoiceRepo.list({ pageSize: 10_000, filters: { poId: po.id } })).items;
  // The order a bill made has no reason to exist without one; an order somebody raised is never touched.
  if (po.fromBill && countedInvoices(all).length === 0) {
    await poRepo.update(po.id, { status: "cancelled", history: addHistory(po, ctx.user.name, `Cancelled with the rejected bill ${invoice.supplierRef}.`, ctx.at).history });
    return undefined;
  }
  for (const other of all.filter((i) => i.status === "matched" || i.status === "difference")) {
    const again = runMatch({ ...other, status: "draft" }, matchInvoice(po, other, all), ctx, { currency: po.currency });
    // A tolerance note from the old match no longer holds, so it is replaced or cleared with the status.
    if (again.ok && again.patch.status !== other.status) await invoiceRepo.update(other.id, { resolution: undefined, ...again.patch });
  }
  return undefined;
}

/** Saves a new invoice and brings the order's invoiced quantities up to date. */
export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Parameters<typeof invoiceRepo.create>[0]) => {
      const created = await invoiceRepo.create(input);
      await syncPoInvoiced(created.poId);
      return created;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["supplier-invoices"] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
  });
}
