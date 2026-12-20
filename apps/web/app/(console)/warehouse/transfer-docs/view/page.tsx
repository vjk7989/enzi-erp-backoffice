"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { TransferDocPage } from "@/src/modules/warehouse/transfer-docs/transfer-doc";

export default function Page() {
  return <RecordRoute backHref="/warehouse" backLabel="Warehouse" render={(id) => <TransferDocPage id={id} />} />;
}
