"use client";

import { ImportPage } from "@/src/modules/money/bank/import-page";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/bank" backLabel="Bank and cash" render={(id) => <ImportPage id={id} />} />;
}
