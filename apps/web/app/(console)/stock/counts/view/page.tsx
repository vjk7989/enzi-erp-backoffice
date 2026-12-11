"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { CountDetail } from "@/src/modules/stock/counts/count-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/counts" backLabel="Counts" render={(id) => <CountDetail id={id} />} />;
}
