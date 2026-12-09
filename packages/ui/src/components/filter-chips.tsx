import * as React from "react";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";

import { cn } from "../lib/utils";

/** Single-select filter; one chip is always active. */
function FilterChips({
  options,
  value,
  onValueChange,
  className,
  ...props
}: Pick<React.ComponentProps<"div">, "aria-label" | "aria-labelledby" | "id"> & {
  className?: string;
  options: { value: string; label: React.ReactNode }[];
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="filter-chips"
      type="single"
      value={value}
      onValueChange={(v) => {
        if (v) onValueChange(v);
      }}
      className={cn("flex flex-wrap gap-2", className)}
      {...props}
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          className="h-7 rounded-full border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=on]:border-foreground data-[state=on]:bg-foreground data-[state=on]:text-background motion-reduce:transition-none"
        >
          {o.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}

export { FilterChips };
