"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { InvoiceDetail } from "@/src/modules/buying/invoices/invoice-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/invoices" backLabel="Supplier invoices" render={(id) => <InvoiceDetail id={id} />} />;
}
