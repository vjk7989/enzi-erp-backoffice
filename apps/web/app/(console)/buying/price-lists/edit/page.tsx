"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { PriceListForm } from "@/src/modules/buying/price-lists/price-list-form";

export default function Page() {
  return <RecordRoute backHref="/buying/price-lists" backLabel="Price lists" render={(id) => <PriceListForm id={id} />} />;
}
