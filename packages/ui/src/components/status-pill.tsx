import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const variants = {
  tone: {
    amber: "bg-status-amber text-status-amber-foreground",
    green: "bg-status-green text-status-green-foreground",
    blue: "bg-status-blue text-status-blue-foreground",
    red: "bg-status-red text-status-red-foreground",
    neutral: "bg-status-neutral text-status-neutral-foreground",
    ink: "bg-ink text-ink-foreground",
  },
};

const statusPillVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center rounded-pill px-1.5 text-[11.5px] leading-4 font-semibold whitespace-nowrap",
  { variants, defaultVariants: { tone: "neutral" } },
);

function StatusPill({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof statusPillVariants>) {
  if (!tone || !Object.hasOwn(variants.tone, tone)) tone = undefined;
  return <span data-slot="status-pill" className={cn(statusPillVariants({ tone }), className)} {...props} />;
}

function CountBadge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="count-badge"
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-primary px-1 text-[11px] font-bold text-primary-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { StatusPill, CountBadge, statusPillVariants };
