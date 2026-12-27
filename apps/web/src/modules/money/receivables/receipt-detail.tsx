"use client";

import { unusedMinor, type CustomerReceipt, type OpenInvoice } from "@enzi/domain/finance/receivables";
import { Button, DetailPanel, Dialog, DialogContent, DialogDescription, DialogTitle, Field, SimpleTable, StatusPill, Textarea, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { gateFor } from "@/src/shell/record-gate";
import { toastFailure } from "@/src/shell/toast-failure";

import { useActor } from "../../buying/requisitions/ctx";
import { bankHooks } from "../bank/data";
import { cancelReceipt, receiptHooks, rupees, splitReceipt, useReceivables } from "./data";
import { SplitFields, useSplit } from "./receipt-form";

/** Asks for a reason before something that changes the books. `onSubmit` gives a sentence when it is refused. */
export function ReasonDialog({ title, description, action, onSubmit, onClose }: {
  title: string; description: string; action: string; onSubmit: (reason: string) => Promise<string | undefined>; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const refused = await onSubmit(reason);
      if (refused) return setError(refused);
      onClose();
    } catch (e) {
      toastFailure(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
        <Field label="Reason" htmlFor="reason">
          <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Not yet
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Puts money not used yet on the customer's open invoices. */
function UseAdvance({ receipt, open }: { receipt: CustomerReceipt; open: OpenInvoice[] }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const split = useSplit(unusedMinor(receipt), open);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError("");
    if (split.allocations.length === 0) return setError("Enter an amount for at least one invoice.");
    setBusy(true);
    try {
      const result = await splitReceipt(receipt.id, split.allocations, ctx());
      if (!result.ok) return setError(result.error);
      await qc.invalidateQueries();
      split.reset();
      toast(`${receipt.number} is updated.`);
    } catch (e) {
      toastFailure(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex max-w-md flex-col gap-3" aria-label="Use the advance">
      <h2 className="font-display text-base font-semibold">Use the advance</h2>
      <SplitFields open={open} split={split} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="w-fit" loading={busy} onClick={() => void save()}>
        Put on invoices
      </Button>
    </section>
  );
}

/** One receipt or write-off: what it covers, the unused money, and cancelling it. */
export function ReceiptDetail({ id }: { id: string }) {
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const { data: receipt, isPending } = receiptHooks.useOne(id);
  const banks = bankHooks.useList({ pageSize: 10_000 }).data?.items ?? [];
  const r = useReceivables();
  const [cancelling, setCancelling] = useState(false);

  const gate = gateFor({ id, isPending, record: receipt, noun: "receipt", back: { label: "Back to receivables", href: "/money/receivables" }, loading: { eyebrow: "Money", title: "Receipt" } });
  if (gate || !receipt) return gate;

  const writeOff = receipt.kind === "write-off";
  const unused = unusedMinor(receipt);
  const open = r.open.filter((i) => i.customerId === receipt.customerId && i.openMinor > 0);
  const cancelled = receipt.cancelled;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={writeOff ? "Write-off" : "Receipt"}
        title={receipt.number}
        back={{ label: "Money · Receivables", href: "/money/receivables" }}
        actions={
          !cancelled &&
          can(writeOff ? "journal.control" : "money.post") && (
            <Button variant="outline" onClick={() => setCancelling(true)}>
              {writeOff ? "Cancel write-off" : "Cancel receipt"}
            </Button>
          )
        }
      />
      {cancelled && (
        <p className="text-sm">
          <StatusPill tone="red">Cancelled</StatusPill> {formatDate(cancelled.on)} by {cancelled.by}: {cancelled.reason}
        </p>
      )}
      <DetailPanel
        title="Details"
        items={[
          { label: "Customer", value: r.nameOf(receipt.customerId) },
          { label: "Date", value: formatDate(receipt.on) },
          { label: "Amount", value: rupees(receipt.amountMinor) },
          ...(writeOff
            ? [{ label: "Reason", value: receipt.note ?? "-" }]
            : [
                { label: "Bank account", value: banks.find((b) => b.companyId === "co-in" && b.ledgerCode === receipt.ledgerCode)?.name ?? receipt.ledgerCode },
                { label: "Reference", value: receipt.reference ?? "-" },
                { label: "Not used", value: rupees(unused) },
              ]),
        ]}
      />
      <SimpleTable
        caption="Invoices covered"
        columns={[
          { key: "invoice", header: "Invoice" },
          { key: "amount", header: "Amount", align: "right" },
        ]}
        rows={receipt.allocations.map((a) => ({ invoice: r.open.find((i) => i.id === a.invoiceId)?.number ?? a.invoiceId, amount: rupees(a.amountMinor) }))}
      />
      {can("money.post") && unused > 0 && open.length > 0 && <UseAdvance receipt={receipt} open={open} />}
      {cancelling && (
        <ReasonDialog
          title={`Cancel ${receipt.number}?`}
          description="It stays in the list, marked, and no longer counts from today."
          action={writeOff ? "Cancel the write-off" : "Cancel the receipt"}
          onClose={() => setCancelling(false)}
          onSubmit={async (reason) => {
            const result = await cancelReceipt(receipt.id, reason, ctx());
            if (!result.ok) return result.error;
            await qc.invalidateQueries();
            toast(`${receipt.number} is cancelled.`);
          }}
        />
      )}
    </div>
  );
}
