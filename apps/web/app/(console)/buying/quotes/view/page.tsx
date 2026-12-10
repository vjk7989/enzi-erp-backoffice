"use client";

import { QuoteDetail } from "@/src/modules/buying/quotes/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/buying/quotes" backLabel="Quotes" render={(id) => <QuoteDetail id={id} />} />;
}
