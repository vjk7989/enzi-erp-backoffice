import { COUNT_STATUS_LABELS, type CountStatus } from "@enzi/domain/stock/count";
import { StatusPill, type StatusTone } from "@enzi/ui";

const TONE: Record<CountStatus, StatusTone> = {
  planned: "neutral",
  counting: "blue",
  submitted: "amber",
  review: "amber",
  "recount-requested": "red",
  approved: "green",
  cancelled: "neutral",
};

export const CountStatusPill = ({ status }: { status: CountStatus }) => <StatusPill tone={TONE[status]}>{COUNT_STATUS_LABELS[status]}</StatusPill>;
