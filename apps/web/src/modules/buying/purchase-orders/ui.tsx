"use client";

import {
  DataTable,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  formatINR,
  formatMoney,
  type StatusTone,
} from "@enzi/ui";
import type { ComponentProps } from "react";
import { poStatusLabel, type PoKind, type PoStatus } from "@enzi/domain/procurement/purchase-order";

const TONES: Record<PoStatus, StatusTone> = {
  draft: "neutral",
  "pending-approval": "amber",
  sent: "blue",
  "materials-issued": "blue",
  confirmed: "blue",
  "in-production": "blue",
  shipped: "blue",
  "partly-received": "amber",
  received: "green",
  closed: "neutral",
  cancelled: "red",
};

export function PoStatusPill({ status, kind }: { status: PoStatus; kind?: PoKind }) {
  return <StatusPill tone={TONES[status]}>{poStatusLabel({ status, kind })}</StatusPill>;
}

/** An amount in the order's currency, with its rupee equivalent when it is not rupees. */
export function Money({ amount, currency, fxRate }: { amount: number; currency: string; fxRate: number }) {
  return (
    <span data-numeric className="font-mono">
      {formatMoney(amount, currency)}
      {currency !== "INR" ? <span className="text-muted-foreground"> · {formatINR(amount * fxRate)}</span> : null}
    </span>
  );
}

export function swatchOf(colour: string | undefined): string {
  const c = colour?.toLowerCase() ?? "";
  return ["ember", "bone", "charcoal", "sage", "navy", "stone"].includes(c) ? c : "stone";
}

export type Columns<T> = ComponentProps<typeof DataTable<T>>["columns"];

/** A labelled single-choice filter with an "all" option first. */
export function FilterSelect({
  label,
  allLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  allLabel: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger aria-label={label} className="h-8 w-auto min-w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
