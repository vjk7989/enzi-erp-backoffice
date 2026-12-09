import { Suspense } from "react";

import { InvoiceList } from "@/src/modules/buying/invoices/invoice-list";

export default function InvoicesPage() {
  return (
    <Suspense>
      <InvoiceList />
    </Suspense>
  );
}
