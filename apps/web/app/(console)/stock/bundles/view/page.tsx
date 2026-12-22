"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BundleDetail } from "@/src/modules/stock/bundles/bundle-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/bundles" backLabel="Bundles" render={(id) => <BundleDetail id={id} />} />;
}
