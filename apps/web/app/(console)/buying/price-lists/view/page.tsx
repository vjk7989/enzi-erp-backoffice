"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { PriceListDetail } from "@/src/modules/buying/price-lists/price-list-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/price-lists" backLabel="Price lists" render={(id) => <PriceListDetail id={id} />} />;
}
