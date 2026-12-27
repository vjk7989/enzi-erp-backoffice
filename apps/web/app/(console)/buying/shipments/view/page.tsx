"use client";

import { IncomingDetail } from "@/src/modules/buying/shipments/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/buying/shipments" backLabel="Incoming shipments" render={(id) => <IncomingDetail id={id} />} />;
}
