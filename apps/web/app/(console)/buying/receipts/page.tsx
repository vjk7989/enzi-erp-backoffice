import { Suspense } from "react";

import { ReceiptList } from "@/src/modules/buying/receipts/receipt-list";

export default function ReceiptsPage() {
  return (
    <Suspense>
      <ReceiptList />
    </Suspense>
  );
}
