"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { BundleForm } from "@/src/modules/stock/bundles/bundle-form";

/** No `?id=` means a new bundle. */
function Chosen() {
  return <BundleForm id={useSearchParams().get("id") || undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Chosen />
    </Suspense>
  );
}
