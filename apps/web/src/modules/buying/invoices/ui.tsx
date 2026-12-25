import { StatusPill, type StatusTone } from "@enzi/ui";
import type { InvoiceStatus } from "@enzi/domain/procurement/supplier-invoice";
import { INVOICE_LABELS } from "./data";

const TONES: Record<InvoiceStatus, StatusTone> = {
  draft: "neutral",
  matched: "green",
  difference: "amber",
  approved: "blue",
  paid: "neutral",
  "on-hold": "red",
  rejected: "red",
};

export function InvoiceStatusPill({ status }: { status: InvoiceStatus }) {
  return <StatusPill tone={TONES[status]}>{INVOICE_LABELS[status]}</StatusPill>;
}
