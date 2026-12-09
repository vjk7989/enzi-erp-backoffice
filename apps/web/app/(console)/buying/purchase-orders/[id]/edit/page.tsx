import { Suspense } from "react";

import { PurchaseOrderForm } from "@/src/modules/buying/purchase-orders/po-form";

export default async function EditPurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
    <PurchaseOrderForm id={id} />
    </Suspense>
  );
}
