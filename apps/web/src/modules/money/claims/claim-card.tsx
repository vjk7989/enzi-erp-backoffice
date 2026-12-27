"use client";

/** The claim of one receipt, lost shipment or parcel: raise it, record the money, or close it (E33.7). */
import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { Claim, ClaimInput } from "@enzi/domain/finance/claim";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogTitle, Field, Input, Textarea, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { useSession } from "@/src/data/session";
import { toastFailure } from "@/src/shell/toast-failure";

import { useActor } from "../../buying/requisitions/ctx";
import { claimHooks, closeClaimNow, raiseClaimNow, recoverClaimNow, type ClaimResult } from "./data";

export const BANK_NOTE = "When the bank statement shows this money, match it to this entry. Do not post the bank line to 4200 a second time.";

type Suggestion = Omit<ClaimInput, "source">;
type Action = "raise" | "money" | "close";

type ShellProps = { title: string; description: string; action: string; save: () => Promise<ClaimResult>; done: (c: Claim) => string; onClose: () => void; children: ReactNode };

/** The frame of the three dialogs: saves, shows the refusal, or says what was done. */
function Shell({ title, description, action, save, done, onClose, children }: ShellProps) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await save();
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(done(r.claim));
      onClose();
    } catch (e) {
      toastFailure(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
        {children}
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

function RaiseDialog({ source, suggestion, onClose }: { source: Claim["source"]; suggestion: Suggestion; onClose: () => void }) {
  const { ctx } = useActor();
  const [against, setAgainst] = useState(suggestion.against);
  const [about, setAbout] = useState(suggestion.about);
  const [value, setValue] = useState(suggestion.value > 0 ? String(suggestion.value) : "");
  return (
    <Shell
      title="Raise a claim"
      description="Nothing goes to the books until money arrives."
      action="Save claim"
      save={() => raiseClaimNow({ source, companyId: suggestion.companyId, currency: suggestion.currency, against, about, value: Number(value) }, ctx())}
      done={(c) => `${c.number} is raised.`}
      onClose={onClose}
    >
      <Field label="Against (carrier, insurer or courier)" htmlFor="claim-against">
        <Input id="claim-against" value={against} onChange={(e) => setAgainst(e.target.value)} />
      </Field>
      <Field label="What happened" htmlFor="claim-about">
        <Textarea id="claim-about" rows={3} value={about} onChange={(e) => setAbout(e.target.value)} />
      </Field>
      <Field label={`Value claimed (${suggestion.currency})`} htmlFor="claim-value">
        <Input id="claim-value" type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
    </Shell>
  );
}

function MoneyDialog({ claim, onClose }: { claim: Claim; onClose: () => void }) {
  const { ctx } = useActor();
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(localToday());
  const [ref, setRef] = useState("");
  return (
    <Shell
      title={`Record money for ${claim.number}`}
      description={`${advanceMoney(claim.value, claim.currency)} was claimed. One payment ends the claim.`}
      action="Save money"
      save={() => recoverClaimNow(claim.id, { amount: Number(amount), on, ref }, ctx())}
      done={(c) => `The money for ${c.number} is saved.`}
      onClose={onClose}
    >
      <Field label={`Amount that came (${claim.currency})`} htmlFor="claim-amount">
        <Input id="claim-amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Date it came" htmlFor="claim-on">
        <Input id="claim-on" type="date" max={localToday()} value={on} onChange={(e) => setOn(e.target.value)} />
      </Field>
      <Field label="Reference (optional)" htmlFor="claim-ref">
        <Input id="claim-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
      </Field>
    </Shell>
  );
}

function CloseDialog({ claim, onClose }: { claim: Claim; onClose: () => void }) {
  const { ctx } = useActor();
  const [reason, setReason] = useState("");
  return (
    <Shell
      title={`Close ${claim.number} without money`}
      description="Nothing goes to the books. You can raise a new claim afterwards."
      action="Close claim"
      save={() => closeClaimNow(claim.id, reason, ctx())}
      done={(c) => `${c.number} is closed.`}
      onClose={onClose}
    >
      <Field label="Your reason" htmlFor="claim-reason">
        <Textarea id="claim-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Shell>
  );
}

/** `suggestion` is what the page proposes; the user may change who it is against, what happened and the value. */
export function ClaimCard({ source, suggestion }: { source: Claim["source"]; suggestion: Suggestion }) {
  const { user } = useSession();
  const { data } = claimHooks.useList({ pageSize: 10_000 });
  const [action, setAction] = useState<Action>();
  if (!data) return null;
  const mine = data.items.filter((c) => c.source.type === source.type && c.source.id === source.id).sort((a, b) => a.number.localeCompare(b.number));
  // A claim closed without money does not count: a new one may be raised (R14).
  const live = mine.find((c) => c.status !== "closed");
  const mayRaise = can(user, source.type === "parcel" ? "shipment.update" : "invoice.match");
  const close = () => setAction(undefined);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Claim</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {mine
          .filter((c) => c.status === "closed")
          .map((c) => (
            <p key={c.id} className="text-muted-foreground">
              {c.number} was closed without money: {c.closeReason}
            </p>
          ))}
        {live ? (
          <p>
            <span className="font-mono font-semibold">{live.number}</span> against {live.against} for {advanceMoney(live.value, live.currency)}. {live.about}
          </p>
        ) : (
          <p>No claim is open.</p>
        )}
        {live?.recovered && (
          <>
            <p>
              Recovered {advanceMoney(live.recovered.amount, live.currency)} on {formatDate(live.recovered.on)}
              {live.recovered.ref ? `, reference ${live.recovered.ref}` : ""}.
            </p>
            <p className="text-muted-foreground">{BANK_NOTE}</p>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {!live && mayRaise && <Button onClick={() => setAction("raise")}>Raise a claim</Button>}
          {live?.status === "open" && can(user, "money.post") && (
            <>
              <Button onClick={() => setAction("money")}>Record money</Button>
              <Button variant="outline" onClick={() => setAction("close")}>
                Close without money
              </Button>
            </>
          )}
        </div>
        {action === "raise" && <RaiseDialog source={source} suggestion={suggestion} onClose={close} />}
        {action === "money" && live && <MoneyDialog claim={live} onClose={close} />}
        {action === "close" && live && <CloseDialog claim={live} onClose={close} />}
      </CardContent>
    </Card>
  );
}
