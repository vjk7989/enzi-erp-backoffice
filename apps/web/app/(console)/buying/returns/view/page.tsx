"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ReturnDetail } from "@/src/modules/buying/returns/return-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/returns" backLabel="Returns and notes" render={(id) => <ReturnDetail id={id} />} />;
}
