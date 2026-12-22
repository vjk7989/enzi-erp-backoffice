"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ConversionDetail } from "@/src/modules/stock/conversions/conversion-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/conversions" backLabel="Conversions" render={(id) => <ConversionDetail id={id} />} />;
}
