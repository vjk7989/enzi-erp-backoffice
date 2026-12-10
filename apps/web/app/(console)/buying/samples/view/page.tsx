"use client";

import { SampleDetail } from "@/src/modules/buying/samples/detail";
import { RecordRoute } from "@/src/shell/record-route";

export default function Page() {
  return <RecordRoute backHref="/buying/samples" backLabel="Samples" render={(id) => <SampleDetail id={id} />} />;
}
