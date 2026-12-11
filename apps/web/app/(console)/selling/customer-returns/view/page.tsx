"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { ReturnDetail } from "@/src/modules/selling/customer-returns/return-detail";

export default function Page() {
  return <RecordRoute backHref="/selling/customer-returns" backLabel="Customer returns" render={(id) => <ReturnDetail id={id} />} />;
}
