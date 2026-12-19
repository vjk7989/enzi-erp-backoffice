"use client";

import { CloseChecklistPage } from "@/src/modules/money/periods/checklist-page";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/periods" backLabel="Periods" render={(id) => <CloseChecklistPage periodId={id} />} />;
}
