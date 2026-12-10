import { Button, EmptyState } from "@enzi/ui";
import Link from "next/link";

export const READ_ONLY = "You can view this but not change it.";

/** Shown instead of a form when the person's role may look at a record but not change it. */
export function ReadOnlyNotice({ back }: { back: { label: string; href: string } }) {
  return (
    <EmptyState
      title={READ_ONLY}
      description="Sourcing and the founder keep this list."
      action={
        <Button asChild variant="outline">
          <Link href={back.href}>{back.label}</Link>
        </Button>
      }
    />
  );
}
