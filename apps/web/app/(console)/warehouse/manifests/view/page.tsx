"use client";

import { RecordRoute } from "@/src/shell/record-route";
import { ManifestDetail } from "@/src/modules/warehouse/manifests/manifest-detail";

export default function Page() {
  return <RecordRoute backHref="/warehouse/manifests" backLabel="Manifests" render={(id) => <ManifestDetail id={id} />} />;
}
