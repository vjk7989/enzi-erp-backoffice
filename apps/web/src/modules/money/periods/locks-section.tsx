"use client";

import { localToday } from "@enzi/domain/dates";
import type { Period } from "@enzi/domain/finance/calendar";
import { LOCK_MODULES, MODULE_LABEL, movesForward, type LockModule } from "@enzi/domain/finance/locks";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger, ErrorState, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useSession } from "@/src/data/session";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { lockHooks, periodHooks } from "../data";
import { clearLock, setLock } from "./locks";

const NONE = "none";
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const month = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

type Company = { id: string; name: string };
type Through = (companyId: string, module: LockModule) => string | undefined;

/** Money › Periods: how far buying, selling, stock and money are locked in each company. */
export function LocksSection({ companyIds }: { companyIds: readonly string[] }) {
  const { can } = useSession();
  const { company } = useMasters();
  const locks = lockHooks.useList({ pageSize: 10_000 });
  const periods = periodHooks.useList({ pageSize: 10_000 });
  if (locks.isError) return <ErrorState message="The module locks could not be loaded." onRetry={() => void locks.refetch()} />;
  const companies = companyIds.map((id) => ({ id, name: company(id)?.name ?? id }));
  const through: Through = (companyId, module) => locks.data?.items.find((l) => l.companyId === companyId && l.module === module)?.through;

  return (
    <section aria-label="Module locks" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Module locks</h2>
        {can("period.close") && locks.data && <LockDialog companies={companies} periods={periods.data?.items ?? []} through={through} />}
      </div>
      {locks.data && (
        <ul aria-label="Locks by module" className="rounded-lg bg-card text-sm text-card-foreground shadow-card">
          {LOCK_MODULES.map((m) => (
            <li key={m} className="grid gap-1 border-b border-border px-4 py-2 last:border-b-0 sm:grid-cols-3">
              <span className="font-semibold">{MODULE_LABEL[m]}</span>
              {companies.map((c) => {
                const to = through(c.id, m);
                return (
                  <span key={c.id}>
                    <span className="text-muted-foreground">{c.name}: </span>
                    {to ? `Locked to ${day(to)}` : "Open"}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LockDialog({ companies, periods, through }: { companies: Company[]; periods: readonly Period[]; through: Through }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [companyId, setCompanyId] = useState(companies[0]!.id);
  const [module, setModule] = useState<LockModule>(LOCK_MODULES[0]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const current = through(companyId, module);
  const next = to === NONE ? undefined : to;
  const back = to !== "" && current !== undefined && next !== current && !movesForward({ current, through: next });
  const ended = periods.filter((p) => p.companyId === companyId && p.end < localToday()).sort((a, b) => b.end.localeCompare(a.end));

  const reset = () => {
    setTo("");
    setReason("");
    setError("");
  };
  const show = (value: boolean) => {
    setOpen(value);
    reset();
  };
  const save = async () => {
    setBusy(true);
    try {
      const target = { companyId, module, reason: back ? reason : "" };
      const r = next === undefined ? await clearLock(target, ctx()) : await setLock({ ...target, through: next }, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(`${MODULE_LABEL[module]} is ${next === undefined ? "open" : `locked to ${day(next)}`} for ${companies.find((c) => c.id === companyId)!.name}.`);
      show(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Change
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Change a module lock</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Nothing dated on or before the lock can be posted.</DialogDescription>
        <Field label="Company" htmlFor="lock-company">
          <Select
            value={companyId}
            onValueChange={(v) => {
              setCompanyId(v);
              reset();
            }}
          >
            <SelectTrigger id="lock-company">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Module" htmlFor="lock-module">
          <Select
            value={module}
            onValueChange={(v) => {
              setModule(v as LockModule);
              reset();
            }}
          >
            <SelectTrigger id="lock-module">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOCK_MODULES.map((m) => (
                <SelectItem key={m} value={m}>
                  {MODULE_LABEL[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Lock to the end of" htmlFor="lock-month" hint={current ? `Now locked to ${day(current)}.` : "Now open."}>
          <Select
            value={to}
            onValueChange={(v) => {
              setTo(v);
              setError("");
            }}
          >
            <SelectTrigger id="lock-month">
              <SelectValue placeholder="Pick a month" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No lock</SelectItem>
              {ended.map((p) => (
                <SelectItem key={p.id} value={p.end}>
                  {month(p.end)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {back && (
          <Field label="Your reason" htmlFor="lock-reason">
            <Textarea id="lock-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={() => show(false)}>
            Cancel
          </Button>
          <Button loading={busy} disabled={to === ""} onClick={() => void save()}>
            Save lock
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
