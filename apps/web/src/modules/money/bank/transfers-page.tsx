"use client";

import { localToday } from "@enzi/domain/dates";
import type { BankAccount } from "@enzi/domain/finance/bank-account";
import { amountText } from "@enzi/domain/finance/chart";
import { convertUnits, formatMinor, rateOn, toMinor } from "@enzi/domain/finance/money";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";

import { useMasters } from "../../buying/masters";
import { useChart } from "../chart/data";
import { bookHooks, companyCode } from "../data";
import { bankHooks } from "./data";
import { recordTransfer, reverseTransfer, useTransfers, type Transfer } from "./transfers";

const ALL = { pageSize: 10_000 } as const;

const useCurrencyOf = () => {
  const books = bookHooks.useList(ALL);
  return (companyId: string) => books.data?.items.find((b) => b.companyId === companyId)?.currency;
};

/** Money › Bank and cash › Transfers: money moved between accounts. A mistake is reversed, never edited. */
export function TransfersPage() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const { transfers, isPending, isError, refetch } = useTransfers();
  const accounts = bankHooks.useList(ALL);
  const currencyOf = useCurrencyOf();
  const [making, setMaking] = useState(false);
  const [reversing, setReversing] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const manage = can("money.post");

  // Stable until the data changes: a table resets to its first page when its rows change identity.
  const rows = useMemo(() => [...transfers], [transfers]);
  const nameOf = (side: Transfer["from"]) => {
    const a = accounts.data?.items.find((x) => x.companyId === side.companyId && x.ledgerCode === side.account);
    return `${a?.name ?? side.account} (${companyCode(side.companyId)})`;
  };
  const moneyOf = (side: Transfer["from"]) => amountText(side.minor, currencyOf(side.companyId));
  const refresh = () => qc.invalidateQueries({ queryKey: ["money-journals"] });

  const reverse = async () => {
    if (!reversing) return;
    const res = await reverseTransfer(reversing, { user, at: new Date().toISOString() });
    setReversing(null);
    setRefusal(res.ok ? null : res.error);
    if (!res.ok) return;
    await refresh();
    toast(`${res.id} is reversed.`);
  };

  return (
    <>
      {refusal && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {refusal}
        </p>
      )}
      <ListScreen
        eyebrow="Money"
        title="Transfers"
        subtitle="Money moved between bank and cash accounts."
        back={{ label: "Money · Bank and cash", href: "/money/bank" }}
        actions={manage ? <Button onClick={() => setMaking(true)}>New transfer</Button> : undefined}
        rows={rows}
        total={rows.length}
        noun="transfers"
        caption="Transfers"
        loading={isPending || accounts.isPending}
        error={isError || accounts.isError ? "The transfers could not be loaded." : undefined}
        onRetry={() => void refetch()}
        empty={<EmptyState title="No transfers yet." description="Move money between accounts, within a company or between Singapore and India." />}
        columns={[
          { id: "number", header: "Number", accessorFn: (t) => t.id },
          { id: "date", header: "Date", accessorFn: (t) => t.date },
          { id: "from", header: "From", accessorFn: (t) => nameOf(t.from) },
          { id: "to", header: "To", accessorFn: (t) => nameOf(t.to) },
          { id: "sent", header: "Sent", accessorFn: (t) => moneyOf(t.from) },
          { id: "received", header: "Received", accessorFn: (t) => moneyOf(t.to) },
          {
            id: "journals",
            header: "Journals",
            accessorFn: (t) => t.journals.map((j) => j.number).join(", "),
            cell: ({ row: { original: t } }) => (
              <span className="flex flex-col">
                {t.journals.map((j) => (
                  <Link key={j.number} href={recordHref("journals", j.number)} className="text-primary-text underline">
                    {j.number}
                  </Link>
                ))}
              </span>
            ),
          },
          {
            id: "status",
            header: "Status",
            accessorFn: (t) => t.status,
            cell: ({ row: { original: t } }) => <StatusPill tone={t.status === "Posted" ? "green" : "neutral"}>{t.status}</StatusPill>,
          },
          ...(manage
            ? [
                {
                  id: "actions",
                  header: "Actions",
                  cell: ({ row: { original: t } }: { row: { original: Transfer } }) =>
                    t.status === "Reversed" ? null : (
                      <Button size="sm" variant="outline" aria-label={`Reverse ${t.id}`} onClick={() => setReversing(t.id)}>
                        Reverse
                      </Button>
                    ),
                },
              ]
            : []),
        ]}
      />
      {making && (
        <TransferDialog
          accounts={accounts.data?.items ?? []}
          onClose={() => setMaking(false)}
          onMade={async (id) => {
            await refresh();
            setRefusal(null);
            setMaking(false);
            toast(`${id} is posted.`);
          }}
        />
      )}
      <ConfirmDialog
        open={reversing !== null}
        onOpenChange={(open) => !open && setReversing(null)}
        title={`Reverse ${reversing ?? ""}?`}
        description="Mirror journals are posted on the transfer's own date. The originals stay as they are."
        confirmLabel="Reverse transfer"
        destructive
        onConfirm={reverse}
      />
    </>
  );
}

const num = (s: string) => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : 0);

function TransferDialog({ accounts, onClose, onMade }: { accounts: readonly BankAccount[]; onClose: () => void; onMade: (id: string) => Promise<void> }) {
  const { user } = useSession();
  const { fx } = useMasters();
  const { chart } = useChart();
  const currencyOf = useCurrencyOf();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [date, setDate] = useState(localToday());
  const [amount, setAmount] = useState("");
  /** What was typed; null shows the day-rate suggestion. */
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const open = accounts.filter((a) => chart.find((c) => c.code === a.ledgerCode)?.status !== "retired");
  const from = open.find((a) => a.id === fromId);
  const to = open.find((a) => a.id === toId);
  const across = !!from && !!to && from.companyId !== to.companyId;
  const sentCcy = from && currencyOf(from.companyId);
  const gotCcy = to && currencyOf(to.companyId);

  const suggestion = () => {
    if (!across || !sentCcy || !gotCcy || !(num(amount) > 0)) return "";
    const rate = rateOn(fx, sentCcy, gotCcy, date);
    return rate === undefined ? "" : formatMinor(convertUnits(toMinor(num(amount), sentCcy), rate), gotCcy);
  };
  const received = typed ?? suggestion();

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await recordTransfer(
        { date, fromId, toId, amount: num(amount), ...(across ? { received: num(received) } : {}) },
        { user, at: new Date().toISOString() },
      );
      if (!res.ok) return setError(res.error);
      await onMade(res.id);
    } finally {
      setBusy(false);
    }
  };

  const picker = (id: string, label: string, value: string, set: (v: string) => void) => (
    <Field label={label} htmlFor={id}>
      <Select
        value={value}
        onValueChange={(v) => {
          set(v);
          setTyped(null);
        }}
      >
        <SelectTrigger id={id}>
          <SelectValue placeholder="Choose an account" />
        </SelectTrigger>
        <SelectContent>
          {open.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {`${a.name} (${companyCode(a.companyId)})`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">New transfer</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">It is posted to the books as soon as you save it.</DialogDescription>
        {picker("tr-from", "From", fromId, setFromId)}
        {picker("tr-to", "To", toId, setToId)}
        <Field label="Date" htmlFor="tr-date">
          <Input id="tr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={across ? `Amount sent (${sentCcy})` : "Amount"} htmlFor="tr-amount">
          <Input id="tr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {across && (
          <Field label={`Amount received (${gotCcy})`} htmlFor="tr-received" hint="Filled at the day rate. Change it to what the bank received.">
            <Input id="tr-received" inputMode="decimal" value={received} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            Post transfer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
