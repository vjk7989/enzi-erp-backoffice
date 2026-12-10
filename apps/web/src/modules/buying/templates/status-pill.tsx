import type { TemplateStatus } from "@enzi/domain/procurement/po-template";
import { StatusPill, statusTone } from "@enzi/ui";

export const TEMPLATE_STATUS: Record<TemplateStatus, { text: string; state: string }> = {
  draft: { text: "Draft", state: "requested" },
  "pending-approval": { text: "Awaiting approval", state: "held" },
  approved: { text: "Approved", state: "released" },
  archived: { text: "Archived", state: "closed" },
};

export function TemplateStatusPill({ status }: { status: TemplateStatus }) {
  return <StatusPill tone={statusTone(TEMPLATE_STATUS[status].state)}>{TEMPLATE_STATUS[status].text}</StatusPill>;
}
