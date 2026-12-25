"use client";

import { useTodayQueue } from "@/src/modules/attention/use-today-queue";

/** How many things wait for the current user today. It sits at the free end of the menu row, so nothing moves when it appears. */
export function TodayCount() {
  const { toGo } = useTodayQueue();
  if (toGo === 0) return null;
  return (
    <span className="ml-auto rounded bg-sidebar-primary px-1.5 text-[11px] font-bold text-sidebar-primary-foreground">{toGo}</span>
  );
}
