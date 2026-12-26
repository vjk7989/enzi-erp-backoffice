"use client";

import { ActionDetail } from "@/src/modules/making/actions/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/making/actions" backLabel="Corrective actions" render={(id) => <ActionDetail id={id} />} />;
}
