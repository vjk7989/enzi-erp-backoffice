"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { PurchaseOrderForm } from "@/src/modules/buying/purchase-orders/po-form";

export default function Page() {
  return <RecordRoute backHref="/buying/purchase-orders" backLabel="Purchase orders" render={(id) => <PurchaseOrderForm id={id} />} />;
}
