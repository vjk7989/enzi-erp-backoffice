"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { StyleDetail } from "@/src/modules/stock/styles/style-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/styles" backLabel="Styles" render={(id) => <StyleDetail id={id} />} />;
}
