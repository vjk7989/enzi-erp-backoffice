"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { SupplierStatement } from "@/src/modules/money/payables/statement";

function Chosen() {
  return <SupplierStatement supplier={useSearchParams().get("supplier") ?? undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Chosen />
    </Suspense>
  );
}
