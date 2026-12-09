import * as React from "react";

import { cn } from "../lib/utils";

function FactRow({ className, ...props }: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="fact-row"
      className={cn("m-0 flex gap-0.5 overflow-hidden rounded-md", className)}
      {...props}
    />
  );
}

/** One cell of a FactRow; `highlight` gives it the amber fill. */
function FactCell({
  label,
  value,
  sub,
  highlight,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="fact-cell"
      className={cn(
        "flex flex-1 flex-col gap-0.5 px-3 py-2",
        highlight ? "bg-highlight text-status-amber-foreground" : "bg-muted text-foreground",
        className,
      )}
    >
      <dt className={cn("text-xs", highlight ? "text-status-amber-foreground" : "text-muted-foreground")}>
        {label}
      </dt>
      <dd data-numeric className="m-0 font-mono text-[13px] font-semibold">
        {value}
      </dd>
      {sub ? (
        <dd className={cn("m-0 text-xs", highlight ? "text-status-amber-foreground" : "text-muted-foreground")}>
          {sub}
        </dd>
      ) : null}
    </div>
  );
}

export { FactRow, FactCell };
