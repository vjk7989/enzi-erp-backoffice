import { StatusPill } from "@enzi/ui";
import type { QcState } from "@enzi/domain/procurement/receipt";

export function ReceiptStatusPill({ status }: { status: "draft" | "posted" }) {
  return status === "posted" ? <StatusPill tone="green">Posted</StatusPill> : <StatusPill tone="neutral">Draft</StatusPill>;
}

export const QC_LABEL: Record<QcState, string> = {
  "awaiting-inspection": "Awaiting inspection",
  passed: "Passed",
  held: "Held",
  rejected: "Rejected",
};
export const QC_TONE = { "awaiting-inspection": "neutral", passed: "green", held: "amber", rejected: "red" } as const;
