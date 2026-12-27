"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ReceiptForm } from "@/src/modules/money/receivables/receipt-form";

function Chosen() {
  return <ReceiptForm customer={useSearchParams().get("customer") ?? undefined} />;
}

export default function Page() {
  return (
    <Suspense>
      <Chosen />
    </Suspense>
  );
}
