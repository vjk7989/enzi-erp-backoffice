"use client";

import { useAttention } from "./use-attention";
import { useTodayState } from "./today-state";

/** The current user's day: what is open, what they put off, what they finished. */
export function useTodayQueue() {
  const a = useAttention();
  const state = useTodayState(a.user.id);
  const doneIds = new Set(state.done.map((d) => d.id));
  const open = a.mine.filter((i) => !doneIds.has(i.id));
  const later = open.filter((i) => state.later.includes(i.id));
  const next = open.filter((i) => !state.later.includes(i.id));
  // When only put-off items are left, the first of them is still the card.
  const current = next[0] ?? later[0];
  return {
    loading: a.loading,
    user: a.user,
    /** The one open card. */
    current,
    upNext: [...next.slice(1), ...later].filter((i) => i !== current),
    laterIds: state.later,
    done: state.done,
    /** Items still to do today, not counting those put off. */
    toGo: next.length,
    laterCount: later.length,
    markDone: state.markDone,
    markLater: state.markLater,
  };
}
