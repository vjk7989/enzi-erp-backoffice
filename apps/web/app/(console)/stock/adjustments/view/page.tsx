"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { AdjustmentDetail } from "@/src/modules/stock/adjustments/adjustment-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/adjustments" backLabel="Adjustments" render={(id) => <AdjustmentDetail id={id} />} />;
}
