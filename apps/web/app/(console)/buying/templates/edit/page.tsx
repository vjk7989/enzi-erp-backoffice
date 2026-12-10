"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { TemplateForm } from "@/src/modules/buying/templates/template-form";

export default function Page() {
  return <RecordRoute backHref="/buying/templates" backLabel="PO templates" render={(id) => <TemplateForm id={id} />} />;
}
