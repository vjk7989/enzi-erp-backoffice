"use client";

import { can } from "@enzi/domain/access";
import { DelegationSchema, delegationState, type Delegation } from "@enzi/domain/procurement/approvals";
import { localToday } from "@enzi/domain/dates";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  ListRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  toast,
} from "@enzi/ui";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { delegationHooks } from "./data";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** `2027-01-04` → `4 Jan 2027` */
const longDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const PILL = { active: { tone: "green", label: "Active" }, planned: { tone: "amber", label: "Planned" }, ended: { tone: "neutral", label: "Ended" } } as const;

export function DelegationsSection() {
  const { user, users } = useSession();
  const manage = can(user, "approvals.manage");
  const { data } = delegationHooks.useList({ pageSize: 500 });
  const remove = delegationHooks.useRemove();
  const [adding, setAdding] = useState(false);
  const items = data?.items ?? [];
  const today = localToday();
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? id;

  return (
    <section aria-label="Delegations" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Delegations</h2>
        {manage && <Button onClick={() => setAdding(true)}>Delegate approvals</Button>}
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">Nobody approves for anyone else.</p>}
      {items.map((d) => {
        const pill = PILL[delegationState(d, today)];
        return (
          <ListRow
            key={d.id}
            pill={<StatusPill tone={pill.tone}>{pill.label}</StatusPill>}
            title={`${nameOf(d.toUserId)} approves for ${nameOf(d.fromUserId)}`}
            meta={`${longDay(d.startDate)} – ${longDay(d.endDate)}`}
            trailing={
              manage && (
                <ConfirmDialog
                  trigger={<Button variant="ghost" size="sm" aria-label={`Remove ${nameOf(d.toUserId)} approves for ${nameOf(d.fromUserId)}`}>Remove</Button>}
                  title="Remove this delegation?"
                  description="They stop approving for them straight away."
                  confirmLabel="Remove"
                  destructive
                  onConfirm={() => void remove.mutateAsync(d.id).then(() => toast("Delegation removed."))}
                />
              )
            }
          />
        );
      })}
      {adding && <DelegationDialog onClose={() => setAdding(false)} />}
    </section>
  );
}

function DelegationDialog({ onClose }: { onClose: () => void }) {
  const { users } = useSession();
  const create = delegationHooks.useCreate();
  const [fromUserId, setFrom] = useState("");
  const [toUserId, setTo] = useState("");
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const active = users.filter((u) => u.status === "active");
  const away = active.filter((u) => can(u, "po.approve") || can(u, "template.approve"));

  const save = async () => {
    const now = new Date().toISOString();
    const parsed = DelegationSchema.safeParse({ id: "new", createdAt: now, updatedAt: now, fromUserId, toUserId, startDate, endDate });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    const { id: _id, createdAt: _c, updatedAt: _u, ...input } = parsed.data as Delegation;
    await create.mutateAsync(input);
    const name = (id: string) => users.find((u) => u.id === id)?.name ?? id;
    toast(`${name(toUserId)} approves for ${name(fromUserId)} from ${longDay(startDate)} to ${longDay(endDate)}.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Delegate approvals</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Both days count.</DialogDescription>
        <Field label="Who is away" htmlFor="dlg-from" error={errors.fromUserId}>
          <Select value={fromUserId} onValueChange={setFrom}>
            <SelectTrigger id="dlg-from">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {away.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Who approves for them" htmlFor="dlg-to" error={errors.toUserId}>
          <Select value={toUserId} onValueChange={setTo}>
            <SelectTrigger id="dlg-to">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {active.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="First day" htmlFor="dlg-start" error={errors.startDate}>
            <Input id="dlg-start" type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Last day" htmlFor="dlg-end" error={errors.endDate}>
            <Input id="dlg-end" type="date" value={endDate} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
