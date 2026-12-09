import { Suspense } from "react";

import { PurchaseOrderList } from "@/src/modules/buying/purchase-orders/po-list";

export default function PurchaseOrdersPage() {
  return (
    <Suspense>
      <PurchaseOrderList />
    </Suspense>
  );
}
