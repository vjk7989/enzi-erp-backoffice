"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { TransferDetail } from "@/src/modules/stock/transfers/transfer-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/transfers" backLabel="Transfers" render={(id) => <TransferDetail id={id} />} />;
}
