"use client";

import { fromMinor, toMinor } from "@enzi/domain/finance/money";
import { oldestFirst, type Allocation, type OpenInvoice } from "@enzi/domain/finance/receivables";
import { Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";

import { ReadOnlyNotice } from "../../buying/read-only";
import { useActor } from "../../buying/requisitions/ctx";
import { bankHooks } from "../bank/data";
import { rupees, saveReceipt, useReceivables } from "./data";

const back = { label: "Money · Receivables", href: "/money/receivables" };
/** Typed rupees in paise; blank is nothing. Not a number, or too long to be money, stays wrong so it is refused. */
const paise = (text: string) => (Math.abs(Number(text)) <= 1e13 ? toMinor(Number(text), "INR") : NaN);

/** The split as typed, starting from the suggestion: oldest due first until the money is used up. */
export function useSplit(amountMinor: number, open: readonly OpenInvoice[]) {
  const [typed, setTyped] = useState<Record<string, string>>();
  const values = typed ?? Object.fromEntries(oldestFirst(amountMinor > 0 ? amountMinor : 0, open).map((a) => [a.invoiceId, String(fromMinor(a.amountMinor, "INR"))]));
  const allocations: Allocation[] = open.map((i) => ({ invoiceId: i.id, amountMinor: paise(values[i.id] ?? "") })).filter((a) => a.amountMinor !== 0);
  return {
    values,
    allocations,
    left: amountMinor - allocations.reduce((s, a) => s + a.amountMinor, 0),
    set: (id: string, text: string) => setTyped({ ...values, [id]: text }),
    reset: () => setTyped(undefined),
  };
}

/** One amount box per open invoice, and what stays as an advance. */
export function SplitFields({ open, split }: { open: readonly OpenInvoice[]; split: ReturnType<typeof useSplit> }) {
  return (
    <div className="flex flex-col gap-3">
      {open.map((i) => (
        <Field key={i.id} label={`Amount for ${i.number}`} htmlFor={`split-${i.id}`} hint={`Due ${formatDate(i.dueOn)} · open ${rupees(i.openMinor)}`}>
          <Input id={`split-${i.id}`} inputMode="decimal" value={split.values[i.id] ?? ""} onChange={(e) => split.set(i.id, e.target.value)} />
        </Field>
      ))}
      {split.left > 0 && <p className="text-sm">{rupees(split.left)} stays as an advance.</p>}
    </div>
  );
}

/** Money › Receivables › Record a receipt: money from a customer into a bank account, split over invoices. `customer` preselects one; an unknown id leaves it empty. */
export function ReceiptForm({ customer }: { customer?: string }) {
  const r = useReceivables();
  const { can } = useSession();
  const { ctx } = useActor();
  const router = useRouter();
  const qc = useQueryClient();
  const banks = (bankHooks.useList({ pageSize: 10_000 }).data?.items ?? []).filter((b) => b.companyId === "co-in");
  const [picked, setCustomerId] = useState(customer ?? "");
  const customerId = r.customers.some((c) => c.id === picked) ? picked : "";
  const [on, setOn] = useState(r.today);
  const [amount, setAmount] = useState("");
  const [ledgerCode, setLedgerCode] = useState("1100");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = r.open.filter((i) => i.customerId === customerId && i.openMinor > 0);
  const amountMinor = paise(amount);
  const split = useSplit(amountMinor, open);

  if (!can("money.post")) return <ReadOnlyNotice back={back} description="Only finance or the founder can record a receipt." />;

  const save = async () => {
    setError("");
    if (!customerId) return setError("Choose a customer.");
    setBusy(true);
    try {
      const result = await saveReceipt({ customerId, on, amountMinor, ledgerCode, ...(reference.trim() ? { reference: reference.trim() } : {}), allocations: split.allocations }, ctx());
      if (!result.ok) return setError(result.error);
      await qc.invalidateQueries();
      toast(`${result.receipt.number} is recorded.`);
      router.push(recordHref("receivables", result.receipt.id));
    } catch (e) {
      toastFailure(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormScreen eyebrow="Money" title="Record a receipt" back={back} onSubmit={save} pending={busy} submitLabel="Save receipt" cancelHref={back.href}>
      <Field label="Customer" htmlFor="receipt-customer">
        <Select
          value={customerId}
          onValueChange={(v) => {
            setCustomerId(v);
            split.reset();
          }}
        >
          <SelectTrigger id="receipt-customer">
            <SelectValue placeholder="Choose a customer" />
          </SelectTrigger>
          <SelectContent>
            {r.customers.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Date" htmlFor="receipt-date">
        <Input id="receipt-date" type="date" max={r.today} value={on} onChange={(e) => setOn(e.target.value)} />
      </Field>
      <Field label="Amount (₹)" htmlFor="receipt-amount">
        <Input
          id="receipt-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            split.reset();
          }}
        />
      </Field>
      <Field label="Bank account" htmlFor="receipt-bank">
        <Select value={ledgerCode} onValueChange={setLedgerCode}>
          <SelectTrigger id="receipt-bank">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {banks.map((b) => (
              <SelectItem key={b.id} value={b.ledgerCode}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Reference" htmlFor="receipt-reference" hint="Cheque or transfer number.">
        <Input id="receipt-reference" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      {customerId && <SplitFields open={open} split={split} />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormScreen>
  );
}
