"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { PurchaseOrderPrint } from "@/src/modules/buying/purchase-orders/po-print";

export default function Page() {
  return <RecordRoute backHref="/buying/purchase-orders" backLabel="Purchase orders" render={(id) => <PurchaseOrderPrint id={id} />} />;
}
