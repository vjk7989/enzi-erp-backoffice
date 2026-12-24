"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { RevaluationPage } from "@/src/modules/money/fx/revaluation-page";

function Chosen() {
  return <RevaluationPage periodId={useSearchParams().get("period") ?? undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Chosen />
    </Suspense>
  );
}
