"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ReceiptDetail } from "@/src/modules/buying/receipts/receipt-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/receipts" backLabel="Receipts" render={(id) => <ReceiptDetail id={id} />} />;
}
