import type { ContractStatus } from "@enzi/domain/procurement/contract";
import { StatusPill, statusTone } from "@enzi/ui";

const LABEL: Record<ContractStatus, { text: string; state: string }> = {
  active: { text: "Active", state: "open" },
  expiring: { text: "Expiring", state: "held" },
  expired: { text: "Expired", state: "rejected" },
  renewed: { text: "Renewed", state: "closed" },
};

export function ContractStatusPill({ status }: { status: ContractStatus }) {
  return <StatusPill tone={statusTone(LABEL[status].state)}>{LABEL[status].text}</StatusPill>;
}
