"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { TaxInvoicePrint } from "@/src/modules/selling/tax-invoices/tax-invoice-print";

export default function Page() {
  return <RecordRoute backHref="/selling/tax-invoices" backLabel="Tax invoices" render={(id) => <TaxInvoicePrint id={id} credit />} />;
}
