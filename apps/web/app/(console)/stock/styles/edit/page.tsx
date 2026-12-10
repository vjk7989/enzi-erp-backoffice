"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { StyleForm } from "@/src/modules/stock/styles/style-form";

export default function Page() {
  return <RecordRoute backHref="/stock/styles" backLabel="Styles" render={(id) => <StyleForm id={id} />} />;
}
