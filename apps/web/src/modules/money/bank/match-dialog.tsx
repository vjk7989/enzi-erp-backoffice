"use client";

import { bankPostAccounts, type BankAccount } from "@enzi/domain/finance/bank-account";
import type { BankEntry, BankLine } from "@enzi/domain/finance/bank-match";
import { amountText } from "@enzi/domain/finance/chart";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@enzi/ui";
import { BankRuleSchema } from "@enzi/domain/finance/bank-rule";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useSession } from "@/src/data/session";

import { useMasters } from "../../buying/masters";
import { storeIdsOf, useChart } from "../chart/data";
import { matchLine } from "./match";
import { saveRule } from "./rules";

const NO_STORE = "__none";

type Props = {
  account: BankAccount;
  line: BankLine;
  /** The entries not yet matched. */
  entries: readonly BankEntry[];
  /** Ticked when the dialog opens. */
  preselected: readonly string[];
  currency: string | undefined;
  onClose: () => void;
  onDone: () => Promise<void>;
};

/** Picks the entries of one statement line; what they leave over goes to an account. */
export function MatchDialog({ account, line, entries, preselected, currency, onClose, onDone }: Props) {
  const { user } = useSession();
  const qc = useQueryClient();
  const { chart } = useChart();
  const m = useMasters();
  const [chosen, setChosen] = useState<string[]>(() => [...preselected]);
  const [code, setCode] = useState("");
  const [storeId, setStoreId] = useState(NO_STORE);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(false);
  const [ruleText, setRuleText] = useState(line.description);

  const left = line.amountMinor - entries.reduce((s, e) => (chosen.includes(e.journal) ? s + e.amountMinor : s), 0);
  const accounts = bankPostAccounts(chart);
  const type = accounts.find((a) => a.code === code)?.type;
  const storeAllowed = left !== 0 && account.companyId === "co-in" && (type === "income" || type === "expense");

  // A rule suggests an account for a whole line: offered once one is chosen and no entry is ticked.
  const canRemember = chosen.length === 0 && left !== 0 && code !== "";

  const submit = async () => {
    const saving = canRemember && remember;
    // Checked before anything is posted.
    const text = BankRuleSchema.shape.text.safeParse(ruleText);
    if (saving && !text.success) return setError(text.error.issues[0]!.message);
    setBusy(true);
    setError("");
    try {
      const store = storeAllowed && storeId !== NO_STORE ? { storeId } : {};
      const ctx = { user, at: new Date().toISOString() };
      const res = await matchLine(account.id, line.id, { journals: chosen, ...(left !== 0 && code && { account: code }), ...store }, ctx);
      if (!res.ok) return setError(res.error);
      if (saving) {
        const saved = await saveRule(
          { accountId: account.id, text: ruleText, direction: line.amountMinor > 0 ? "in" : "out", ledgerCode: code, ...store },
          ctx,
        );
        if (!saved.ok) toast.error(saved.error);
        await qc.invalidateQueries({ queryKey: ["bank-rules"] });
      }
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Match statement line</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {`${line.date} · ${line.description} · ${amountText(line.amountMinor, currency)}`}
        </DialogDescription>
        {entries.length === 0 && <p className="text-sm text-muted-foreground">No entries are waiting. Choose an account for the whole line.</p>}
        {entries.map((e) => (
          <Label key={e.journal} className="flex items-center gap-2">
            <Checkbox
              checked={chosen.includes(e.journal)}
              onChange={(event) => {
                const on = event.target.checked;
                setChosen((c) => (on ? [...c, e.journal] : c.filter((n) => n !== e.journal)));
                setError("");
              }}
            />
            {`${e.date} · ${e.memo} · ${amountText(e.amountMinor, currency)}`}
          </Label>
        ))}
        <p className="text-sm font-semibold">{`Left to post: ${amountText(left, currency)}`}</p>
        {left !== 0 && (
          <Field label="Account for what is left" htmlFor="mt-account">
            <Select value={code} onValueChange={setCode}>
              <SelectTrigger id="mt-account">
                <SelectValue placeholder="Choose an account" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.code} value={a.code}>
                    {`${a.code} · ${a.name}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {storeAllowed && (
          <Field label="Store" htmlFor="mt-store">
            <Select value={storeId} onValueChange={setStoreId}>
              <SelectTrigger id="mt-store">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_STORE}>Not for a store</SelectItem>
                {storeIdsOf(m.locations).map((id) => (
                  <SelectItem key={id} value={id}>
                    {m.location(id)?.name ?? id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {canRemember && (
          <>
            <Label className="flex items-center gap-2">
              <Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Do this every time
            </Label>
            {remember && (
              <Field label="Description contains" htmlFor="mt-rule" hint="Keep only the words that come back every time.">
                <Input id="mt-rule" value={ruleText} onChange={(e) => setRuleText(e.target.value)} />
              </Field>
            )}
          </>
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
            {left === 0 ? "Match" : "Post and match"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
