"use client";

import { Skeleton } from "@enzi/ui";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { StyleForm } from "@/src/modules/stock/styles/style-form";

/** `?copy=<id>` fills the form from that style. */
function NewStyle() {
  return <StyleForm copyId={useSearchParams().get("copy") || undefined} />;
}

export default function NewStylePage() {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <NewStyle />
    </Suspense>
  );
}
