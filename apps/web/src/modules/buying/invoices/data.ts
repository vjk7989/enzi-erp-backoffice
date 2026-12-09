import { invoicedByLine, SupplierInvoiceSchema, type InvoiceStatus, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
};

/** An order line's "invoiced" figure is what all its invoices bill; call after an invoice is saved. */
export async function syncPoInvoiced(poId: string): Promise<void> {
  const po = await poRepo.get(poId);
  if (!po) return;
  const billed = invoicedByLine((await invoiceRepo.list({ pageSize: 10_000, filters: { poId } })).items);
  await poRepo.update(poId, { lines: po.lines.map((l) => ({ ...l, invoicedQty: billed[l.id] ?? 0 })) });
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
