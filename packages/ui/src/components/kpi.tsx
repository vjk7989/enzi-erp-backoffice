import * as React from "react";

import { cn } from "../lib/utils";
import { useLinkComponent } from "./link-context";

const META_TONES = {
  muted: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
};
type MetaTone = keyof typeof META_TONES;

const STRIP_TONES = {
  info: "border-t-info",
  warning: "border-t-warning",
  success: "border-t-success",
};
type StripTone = keyof typeof STRIP_TONES;

function pick<T extends Record<string, string>>(map: T, key: string | undefined, fallback: keyof T) {
  return map[key && Object.hasOwn(map, key) ? key : (fallback as string)];
}

type KpiProps = {
  label: React.ReactNode;
  value: React.ReactNode;
  meta?: React.ReactNode;
  metaTone?: MetaTone;
  /** Number in the warning colour. */
  warn?: boolean;
  /** Salmon fill: the one tile that needs someone. */
  attention?: boolean;
};

function KpiBody({ label, value, meta, metaTone, warn }: KpiProps) {
  return (
    <>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        data-numeric
        className={cn(
          "font-display text-[28px] leading-8 font-extrabold tracking-tight",
          warn && "text-warning",
        )}
      >
        {value}
      </div>
      {meta ? <div className={cn("text-xs", pick(META_TONES, metaTone, "muted"))}>{meta}</div> : null}
    </>
  );
}

function KpiTile({
  label,
  value,
  meta,
  metaTone,
  warn,
  attention,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & KpiProps & { children?: React.ReactNode }) {
  return (
    <div
      data-slot="kpi-tile"
      className={cn(
        "flex flex-col gap-1 rounded-lg p-4 shadow-card",
        attention ? "bg-attention text-attention-foreground" : "bg-card text-card-foreground",
        className,
      )}
      {...props}
    >
      <KpiBody label={label} value={value} meta={meta} metaTone={metaTone} warn={warn} />
      {children}
    </div>
  );
}

function KpiStrip({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="kpi-strip"
      className={cn("grid auto-cols-fr grid-flow-col gap-3.5 max-md:grid-flow-row max-md:grid-cols-1", className)}
      {...props}
    />
  );
}

/** One pipeline stage: 3 px top border by stage type; a link when `href` is given. */
function KpiStripItem({
  label,
  value,
  meta,
  metaTone,
  warn,
  attention,
  tone,
  href,
  className,
}: KpiProps & { tone?: StripTone; href?: string; className?: string }) {
  const Link = useLinkComponent();
  const cls = cn(
    "flex flex-col gap-1 rounded-lg border-t-[3px] p-4 shadow-card",
    pick(STRIP_TONES, tone, "info"),
    attention ? "bg-attention text-attention-foreground" : "bg-card text-card-foreground",
    href && "transition-shadow hover:shadow-raised",
    className,
  );
  const body = <KpiBody label={label} value={value} meta={meta} metaTone={metaTone} warn={warn} />;
  return href ? (
    <Link data-slot="kpi-strip-item" href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div data-slot="kpi-strip-item" className={cls}>
      {body}
    </div>
  );
}

export { KpiTile, KpiStrip, KpiStripItem };
