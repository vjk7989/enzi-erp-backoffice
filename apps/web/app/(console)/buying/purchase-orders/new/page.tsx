import { Suspense } from "react";

import { PurchaseOrderForm } from "@/src/modules/buying/purchase-orders/po-form";

export default function NewPurchaseOrderPage() {
  return (
    <Suspense>
      <PurchaseOrderForm />
    </Suspense>
  );
}
