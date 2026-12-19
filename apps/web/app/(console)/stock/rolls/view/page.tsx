"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { RollDetail } from "@/src/modules/stock/rolls/roll-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/rolls" backLabel="Fabric rolls" render={(id) => <RollDetail id={id} />} />;
}
