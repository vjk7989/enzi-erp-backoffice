"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BusinessOrderDetail } from "@/src/modules/selling/business-orders/detail";

export default function Page() {
  return <RecordRoute backHref="/selling/business-orders" backLabel="Business orders" render={(id) => <BusinessOrderDetail id={id} />} />;
}
