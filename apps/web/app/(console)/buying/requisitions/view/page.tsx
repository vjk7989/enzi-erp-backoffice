"use client";

import { RequisitionDetail } from "@/src/modules/buying/requisitions/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/buying/requisitions" backLabel="Requisitions" render={(id) => <RequisitionDetail id={id} />} />;
}
