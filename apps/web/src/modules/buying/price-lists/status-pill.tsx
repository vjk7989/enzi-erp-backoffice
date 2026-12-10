import type { PriceStatus } from "@enzi/domain/procurement/price-list";
import { StatusPill, statusTone } from "@enzi/ui";

const LABEL: Record<PriceStatus, { text: string; state: string }> = {
  active: { text: "In force", state: "open" },
  scheduled: { text: "Starts later", state: "requested" },
  expired: { text: "Ended", state: "closed" },
};

export function PriceStatusPill({ status }: { status: PriceStatus }) {
  return <StatusPill tone={statusTone(LABEL[status].state)}>{LABEL[status].text}</StatusPill>;
}
