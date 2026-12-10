"use client";

import { QuoteCompare } from "@/src/modules/buying/quotes/compare";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/buying/quotes" backLabel="Quotes" render={(id) => <QuoteCompare id={id} />} />;
}
