"use client";

import { Skeleton } from "@enzi/ui";
import { Suspense } from "react";

import { GeneralLedger } from "@/src/modules/money/journals/general-ledger";

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <GeneralLedger />
    </Suspense>
  );
}
