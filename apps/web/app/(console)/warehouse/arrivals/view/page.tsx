"use client";

import { ArrivalDetail } from "@/src/modules/warehouse/arrivals/arrival-detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/warehouse/arrivals" backLabel="Arrivals" render={(id) => <ArrivalDetail id={id} />} />;
}
