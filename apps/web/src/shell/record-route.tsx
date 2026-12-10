"use client";

import { Button, EmptyState, Skeleton } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";

type RecordRouteProps = {
  render: (id: string) => ReactNode;
  /** Where to send someone who arrives without a record, usually the collection list. */
  backHref: string;
  backLabel: string;
};

function Chosen({ render, backHref, backLabel }: RecordRouteProps) {
  const id = useSearchParams().get("id");
  if (!id?.trim()) {
    return (
      <EmptyState
        title="No record was chosen."
        description="Open one from the list."
        action={
          <Button asChild variant="outline">
            <Link href={backHref}>Back to {backLabel.toLowerCase()}</Link>
          </Button>
        }
      />
    );
  }
  return <>{render(id)}</>;
}

/** A record page reads its id from `?id=` (ADR-029); use it as the body of a route file. */
export function RecordRoute(props: RecordRouteProps) {
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <Chosen {...props} />
    </Suspense>
  );
}
