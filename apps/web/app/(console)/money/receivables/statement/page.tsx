"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { CustomerStatement } from "@/src/modules/money/receivables/statement";

function Chosen() {
  return <CustomerStatement customer={useSearchParams().get("customer") ?? undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Chosen />
    </Suspense>
  );
}
