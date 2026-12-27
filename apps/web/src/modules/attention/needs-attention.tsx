"use client";

import { ATTENTION_KINDS, ATTENTION_SEVERITIES } from "@enzi/domain/activity";
import {
  EmptyState,
  Field,
  ListRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusPill,
} from "@enzi/ui";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { SEVERITY_TONE } from "./tones";
import { useAttention } from "./use-attention";

const ALL = "all";
const KIND_LABEL: Record<(typeof ATTENTION_KINDS)[number], string> = {
  "short-delivery": "Delivery problems",
  "late-po": "Late orders",
  "quotes-to-award": "Quotes to award",
  "sample-awaiting": "Samples to approve",
  "invoice-difference": "Invoice differences",
  "contract-expiring": "Contracts ending",
  "requisition-awaiting": "Requisitions to approve",
  "return-unacknowledged": "Notes to chase",
  "approval-waiting": "Waiting for approval",
  "count-difference": "Count differences",
  "count-due": "Counts to do",
  "transfer-short": "Transfers received short",
  "stock-out": "Stock-outs",
  "receipt-claim": "Carrier claims to raise",
  "shipment-late": "Shipments running late",
  "delivery-failed": "Failed deliveries",
  "parcel-no-news": "Parcels without news",
  "review-negative": "Negative reviews",
  "till-difference": "Till differences",
  "pick-short": "Pick shorts to count",
  "putaway-waiting": "Waiting for a bin",
  "arrival-documents-missing": "Arrival documents missing",
  "techpack-awaiting": "Tech packs to approve",
  "production-late": "Production running late",
  "inspection-due": "Inspections due",
  "reinspection-needed": "Re-inspections needed",
  "payment-approval": "Payments to approve",
  "payment-overdue": "Payments overdue",
  "receivable-overdue": "Customer invoices overdue",
  "posting-exception": "Postings to fix",
  "bank-unverified": "Bank details to verify",
  "settlement-unmatched": "Settlements to match",
  "action-late": "Corrective actions running late",
  "action-check": "Corrective actions to check",
  "incoming-shipment": "Incoming shipments to chase",
};
const SEVERITY_LABEL = { critical: "Urgent", warning: "Soon", info: "Routine" } as const;

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = `na-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <Field label={label} htmlFor={id} className="w-52">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function NeedsAttention() {
  const { loading, all, users } = useAttention();
  const [owner, setOwner] = useState(ALL);
  const [kind, setKind] = useState(ALL);
  const [severity, setSeverity] = useState(ALL);

  const name = (id: string) => users.find((u) => u.id === id)?.name ?? "Nobody yet";
  const rows = all.filter((i) => (owner === ALL || i.ownerId === owner) && (kind === ALL || i.kind === kind) && (severity === ALL || i.severity === severity));

  return (
    <>
      <PageHeader
        eyebrow="Needs attention"
        title={loading ? "Needs attention" : all.length === 0 ? "Nothing needs anyone right now" : `${all.length} ${all.length === 1 ? "thing needs" : "things need"} someone`}
        subtitle="Everything that is waiting on a person, soonest deadline first."
      />
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <Filter label="Who" value={owner} onChange={setOwner} options={[{ value: ALL, label: "Everyone" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <Filter label="What" value={kind} onChange={setKind} options={[{ value: ALL, label: "Everything" }, ...ATTENTION_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))]} />
        <Filter label="How urgent" value={severity} onChange={setSeverity} options={[{ value: ALL, label: "Any" }, ...ATTENTION_SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))]} />
      </div>
      <div className="mt-6 flex flex-col gap-3">
        {loading ? (
          <Skeleton className="h-24 w-full" />
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing matches those filters." description="Choose Everyone, Everything and Any to see the whole list." />
        ) : (
          rows.map((i) => (
            <ListRow
              key={i.id}
              href={i.recordHref}
              pill={<StatusPill tone={SEVERITY_TONE[i.severity]}>{i.pill}</StatusPill>}
              title={i.title}
              meta={
                <>
                  {i.detail && i.detail !== i.ref ? <span className="block">{i.detail}</span> : null}
                  <span className="block">{`${i.ref} · ${i.deadline} · ${name(i.ownerId)}`}</span>
                </>
              }
            />
          ))
        )}
      </div>
    </>
  );
}
