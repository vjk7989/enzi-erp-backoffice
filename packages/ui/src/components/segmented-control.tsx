import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "../lib/utils";

/** Switches views of the same page. Two to five options; the page renders the view itself. */
function SegmentedControl({
  options,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  ...props
}: Omit<React.ComponentProps<typeof TabsPrimitive.Root>, "children"> & {
  options: { value: string; label: React.ReactNode }[];
}) {
  return (
    <TabsPrimitive.Root data-slot="segmented-control" {...props}>
      <TabsPrimitive.List
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        className={cn("inline-flex items-center gap-0.5 rounded-md bg-track p-[3px]", className)}
      >
        {options.map((o) => (
          <TabsPrimitive.Trigger
            key={o.value}
            value={o.value}
            className="rounded-sm px-3 py-1 text-[12.5px] font-semibold text-muted-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-card motion-reduce:transition-none"
          >
            {o.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}

export { SegmentedControl };
