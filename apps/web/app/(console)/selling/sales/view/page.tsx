"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { SaleView } from "@/src/modules/selling/till/sale-view";

export default function Page() {
  return <RecordRoute backHref="/selling/till" backLabel="Till" render={(id) => <SaleView id={id} />} />;
}
