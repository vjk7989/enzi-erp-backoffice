import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "../lib/utils";

const FILL_TONES = {
  ink: "bg-foreground",
  success: "bg-success",
  warning: "bg-warning",
  primary: "bg-primary",
};
type ProgressTone = keyof typeof FILL_TONES;

const SIZES = { 3: "h-[3px]", 4: "h-1", 6: "h-1.5", 8: "h-2" };
type ProgressSize = keyof typeof SIZES;

/** Always pair with the figures in text; give it an `aria-label`. */
function ProgressBar({
  value,
  max = 100,
  tone,
  size,
  className,
  ...props
}: Omit<React.ComponentProps<typeof ProgressPrimitive.Root>, "value" | "max"> & {
  value: number;
  max?: number;
  tone?: ProgressTone;
  size?: ProgressSize;
}) {
  const fill = FILL_TONES[tone && Object.hasOwn(FILL_TONES, tone) ? tone : "ink"];
  const height = SIZES[size && Object.hasOwn(SIZES, size) ? size : 4];
  const safeMax = max > 0 ? max : 1;
  const safeValue = max > 0 ? Math.min(max, Math.max(0, value)) : 0;
  const pct = (safeValue / safeMax) * 100;
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={safeValue}
      max={safeMax}
      className={cn("relative w-full overflow-hidden rounded-full bg-track", height, className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn("h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none", fill)}
        style={{ width: `${pct}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

/** Segments on one track: ink done, orange current, track remaining; or green released + amber held. */
function SegmentedProgress({
  segments,
  total,
  size,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  segments: { value: number; tone?: ProgressTone }[];
  total: number;
  size?: ProgressSize;
}) {
  const height = SIZES[size && Object.hasOwn(SIZES, size) ? size : 4];
  return (
    <div
      data-slot="segmented-progress"
      role="img"
      className={cn("flex w-full gap-0.5 overflow-hidden rounded-full bg-track", height, className)}
      {...props}
    >
      {segments.map((s, i) => {
        const before = segments.slice(0, i).reduce((sum, p) => sum + Math.max(0, p.value), 0);
        const room = Math.max(0, total - before);
        const width = total > 0 ? (Math.min(Math.max(0, s.value), room) / total) * 100 : 0;
        return (
          <div
            key={i}
            className={cn("h-full", FILL_TONES[s.tone && Object.hasOwn(FILL_TONES, s.tone) ? s.tone : "ink"])}
            style={{ width: `${width}%` }}
          />
        );
      })}
    </div>
  );
}

export { ProgressBar, SegmentedProgress };
