"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { TaxInvoiceView } from "@/src/modules/selling/tax-invoices/tax-invoice-view";

export default function Page() {
  return <RecordRoute backHref="/selling/tax-invoices" backLabel="Tax invoices" render={(id) => <TaxInvoiceView id={id} credit />} />;
}
