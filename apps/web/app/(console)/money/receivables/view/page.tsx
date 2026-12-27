"use client";

import { ReceiptDetail } from "@/src/modules/money/receivables/receipt-detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/receivables" backLabel="Receivables" render={(id) => <ReceiptDetail id={id} />} />;
}
