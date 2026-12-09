import * as React from "react";

import { cn } from "../lib/utils";

export const inputStyles =
  "h-9 w-full min-w-0 rounded-sm border border-input bg-card px-3 py-1 text-sm transition-colors outline-none placeholder:text-muted-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputStyles, className)}
      {...props}
    />
  );
}

export { Input };
