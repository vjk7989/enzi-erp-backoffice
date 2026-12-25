import { RETURN_TYPE_LABELS, type ReturnNote, type ReturnStatus } from "@enzi/domain/procurement/return-note";
import { StatusPill, statusTone } from "@enzi/ui";

const STATUS: Record<ReturnStatus, { label: string; state: string }> = {
  raised: { label: "Raised", state: "to resolve" },
  sent: { label: "Sent", state: "on the way" },
  acknowledged: { label: "Acknowledged", state: "agreed" },
  settled: { label: "Settled", state: "delivered" },
};

export function ReturnStatusPill({ status }: { status: ReturnStatus }) {
  return <StatusPill tone={statusTone(STATUS[status].state)}>{STATUS[status].label}</StatusPill>;
}

export const typeLabel = (n: Pick<ReturnNote, "type">) => RETURN_TYPE_LABELS[n.type];
export const statusLabel = (s: ReturnStatus) => STATUS[s].label;
