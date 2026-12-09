export const STATUS_TONES = ["amber", "green", "blue", "red", "neutral", "ink"] as const;
export type StatusTone = (typeof STATUS_TONES)[number];

// The one place that maps a record state (lower case) to a tone. Pages never pick a colour.
const STATE_TONES: Record<string, StatusTone> = {
  held: "amber",
  short: "amber",
  "partly received": "amber",
  "running low": "amber",
  "to resolve": "amber",
  passed: "green",
  ready: "green",
  balanced: "green",
  delivered: "green",
  released: "green",
  open: "green",
  "on the way": "blue",
  "quotes in": "blue",
  "in progress": "blue",
  picking: "blue",
  packed: "blue",
  agreed: "blue",
  urgent: "red",
  out: "red",
  damaged: "red",
  rejected: "red",
  paid: "neutral",
  requested: "neutral",
  confirmed: "neutral",
  closed: "neutral",
};

/** Tone for a record state; an unknown state is neutral. */
export function statusTone(state: string): StatusTone {
  const key = state.trim().toLowerCase();
  return Object.hasOwn(STATE_TONES, key) ? STATE_TONES[key] : "neutral";
}
