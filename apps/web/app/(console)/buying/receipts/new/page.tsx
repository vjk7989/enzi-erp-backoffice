import { Suspense } from "react";

import { ReceiptForm } from "@/src/modules/buying/receipts/receipt-form";

export default function NewReceiptPage() {
  return (
    <Suspense>
      <ReceiptForm />
    </Suspense>
  );
}
