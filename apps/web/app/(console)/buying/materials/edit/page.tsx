"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { MaterialForm } from "@/src/modules/buying/materials/material-form";

export default function Page() {
  return <RecordRoute backHref="/buying/materials" backLabel="Materials" render={(id) => <MaterialForm id={id} />} />;
}
