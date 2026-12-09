import * as React from "react";

import { cn } from "../lib/utils";

const CURRENT_BAR = {
  lifecycle: "bg-foreground",
  wizard: "bg-primary",
};

/** Lifecycle of a record. `current` is the zero-based index; `attention` turns the current bar amber. */
function Stepper({
  steps,
  current,
  attention,
  variant,
  className,
  ...props
}: Omit<React.ComponentProps<"ol">, "children"> & {
  steps: string[];
  current: number;
  attention?: boolean;
  variant?: keyof typeof CURRENT_BAR;
}) {
  const kind = variant && Object.hasOwn(CURRENT_BAR, variant) ? variant : "lifecycle";
  return (
    <div data-slot="stepper">
      <p className="mb-2 text-xs text-muted-foreground md:hidden">
        Step {Math.min(Math.max(current, 0), Math.max(steps.length - 1, 0)) + 1} of {steps.length}
      </p>
      <ol className={cn("m-0 flex list-none gap-1 p-0", className)} {...props}>
        {steps.map((label, i) => {
          const isCurrent = i === current;
          return (
            <li
              key={label}
              aria-current={isCurrent ? "step" : undefined}
              className={cn("flex flex-1 flex-col gap-1.5", !isCurrent && "max-md:hidden")}
            >
              <span
                aria-hidden
                className={cn(
                  "h-[3px] rounded-full",
                  i < current && "bg-foreground",
                  isCurrent && (attention ? "bg-warning" : CURRENT_BAR[kind]),
                  i > current && "bg-track",
                )}
              />
              <span
                className={cn(
                  "text-xs",
                  isCurrent ? (attention ? "font-bold text-warning" : "font-bold text-foreground") : "text-muted-foreground",
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export { Stepper };
