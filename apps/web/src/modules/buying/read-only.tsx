import { Button, EmptyState } from "@enzi/ui";
import Link from "next/link";

export const READ_ONLY = "You can view this but not change it.";

/** Shown instead of a form when the person's role may look at a record but not change it. */
export function ReadOnlyNotice({ back, description = "Sourcing and the founder keep this list." }: { back: { label: string; href: string }; description?: string }) {
  return (
    <EmptyState
      title={READ_ONLY}
      description={description}
      action={
        <Button asChild variant="outline">
          <Link href={back.href}>{back.label}</Link>
        </Button>
      }
    />
  );
}
