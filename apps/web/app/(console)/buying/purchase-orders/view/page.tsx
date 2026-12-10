"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/purchase-orders" backLabel="Purchase orders" render={(id) => <PurchaseOrderDetail id={id} />} />;
}
