import type { StatusTone } from "@enzi/ui";

import type { Attention } from "./engine";

/** The one place that maps how urgent an item is to a pill colour. */
export const SEVERITY_TONE: Record<Attention["severity"], StatusTone> = {
  critical: "red",
  warning: "amber",
  info: "blue",
};
