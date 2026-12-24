"use client";

import { ReconcilePage } from "@/src/modules/money/bank/reconcile-page";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/bank" backLabel="Bank and cash" render={(id) => <ReconcilePage id={id} />} />;
}
