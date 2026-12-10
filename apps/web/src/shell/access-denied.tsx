import { Button, EmptyState } from "@enzi/ui";
import Link from "next/link";

/** What a page shows when the person's role does not include its area. */
export function AccessDenied({ area }: { area: string }) {
  return (
    <EmptyState
      title={`You don't have access to ${area}.`}
      description="Your role does not include this part of the console."
      action={
        <Button asChild variant="outline">
          <Link href="/today">Go to Today</Link>
        </Button>
      }
    />
  );
}
