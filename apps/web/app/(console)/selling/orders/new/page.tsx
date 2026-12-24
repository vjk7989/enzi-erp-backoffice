"use client";

import { Skeleton } from "@enzi/ui";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { OrderForm } from "@/src/modules/selling/orders/order-form";

/** `?copy=<id>` fills the form from that order. */
function NewOrder() {
  return <OrderForm copyId={useSearchParams().get("copy") || undefined} />;
}

export default function NewOrderPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <NewOrder />
    </Suspense>
  );
}
