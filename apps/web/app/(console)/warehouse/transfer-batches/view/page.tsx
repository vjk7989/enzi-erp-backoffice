"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BatchDetail } from "@/src/modules/warehouse/transfer-batches/batch-detail";

export default function Page() {
  return <RecordRoute backHref="/warehouse/transfer-batches" backLabel="Transfer batches" render={(id) => <BatchDetail id={id} />} />;
}
