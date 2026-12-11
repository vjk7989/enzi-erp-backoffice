import type { TransferStatus } from "@enzi/domain/stock/transfer";
import { StatusPill, statusTone } from "@enzi/ui";

const STATUS: Record<TransferStatus, { label: string; state: string }> = {
  requested: { label: "Requested", state: "open" },
  picked: { label: "Picked", state: "picking" },
  dispatched: { label: "On the way", state: "on the way" },
  received: { label: "Received", state: "delivered" },
  "received-short": { label: "Received short", state: "to resolve" },
  closed: { label: "Closed", state: "paid" },
  cancelled: { label: "Cancelled", state: "paid" },
};

export const statusLabel = (s: TransferStatus) => STATUS[s].label;

export function TransferStatusPill({ status }: { status: TransferStatus }) {
  return <StatusPill tone={statusTone(STATUS[status].state)}>{STATUS[status].label}</StatusPill>;
}
