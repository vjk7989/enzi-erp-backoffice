"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { OrderDetail } from "@/src/modules/selling/orders/order-detail";

export default function Page() {
  return <RecordRoute backHref="/selling/orders" backLabel="Orders" render={(id) => <OrderDetail id={id} />} />;
}
