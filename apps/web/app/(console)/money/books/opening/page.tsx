"use client";

import { OpeningBalancesPage } from "@/src/modules/money/opening/opening-page";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/money/books" backLabel="Books" render={(id) => <OpeningBalancesPage companyId={id} />} />;
}
