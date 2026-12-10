import * as React from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "../lib/utils";
import { useLinkComponent } from "./link-context";

/** Whole row is the link when `href` is given. Pill, title, meta line, optional leading avatar and trailing value. */
function ListRow({
  href,
  pill,
  title,
  meta,
  leading,
  trailing,
  className,
}: {
  href?: string;
  pill?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  const Link = useLinkComponent();
  const cls = cn(
    "flex min-h-[72px] items-center gap-3 rounded-lg bg-card px-4 py-3 text-card-foreground shadow-card transition-shadow duration-150 motion-reduce:transition-none",
    href && "hover:shadow-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
    className,
  );
  const body = (
    <>
      {leading}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        {pill}
        <span className="font-display text-sm font-semibold">{title}</span>
        {meta ? <span className="text-xs text-muted-foreground">{meta}</span> : null}
      </div>
      {trailing ? <span data-numeric className="font-mono text-[13px] font-semibold">{trailing}</span> : null}
      {href ? <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : null}
    </>
  );
  return href ? (
    <Link data-slot="list-row" href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div data-slot="list-row" className={cls}>
      {body}
    </div>
  );
}

export { ListRow };
