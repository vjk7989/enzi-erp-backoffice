import { Suspense } from "react";

import { InvoiceForm } from "@/src/modules/buying/invoices/invoice-form";

export default function NewInvoicePage() {
  return (
    <Suspense>
      <InvoiceForm />
    </Suspense>
  );
}
