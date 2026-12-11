"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { SkuDetail } from "@/src/modules/stock/sku/sku-detail";

export default function Page() {
  return <RecordRoute backHref="/stock" backLabel="Stock" render={(id) => <SkuDetail id={id} />} />;
}
