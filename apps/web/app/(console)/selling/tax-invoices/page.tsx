import { Suspense } from "react";
import { TaxInvoiceList } from "@/src/modules/selling/tax-invoices/tax-invoice-list";

export default function TaxInvoicesPage() {
  return (
    <Suspense>
      <TaxInvoiceList />
    </Suspense>
  );
}
