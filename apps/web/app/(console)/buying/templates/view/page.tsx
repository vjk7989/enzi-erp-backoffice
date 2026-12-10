"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { TemplateDetail } from "@/src/modules/buying/templates/template-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/templates" backLabel="PO templates" render={(id) => <TemplateDetail id={id} />} />;
}
