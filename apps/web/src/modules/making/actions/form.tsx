"use client";

import { localToday } from "@enzi/domain/dates";
import { canOwnAction, openAction, type CorrectiveAction } from "@enzi/domain/production/corrective-action";
import { Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { recordHref } from "@/src/shell/links";

import { useMasters } from "../../buying/masters";
import { ReadOnlyNotice } from "../../buying/read-only";
import { useActor } from "../../buying/requisitions/ctx";
import { serial } from "../tech-packs/data";
import { SOURCE_LABELS, actionHooks, actionRepo } from "./data";

export type ActionStart = { supplier?: string; problem?: string; source?: CorrectiveAction["source"] };

/** Only people who can mark an action done are offered. */
export function OwnerSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { users } = useSession();
  return (
    <Field label="Owner" htmlFor="ca-owner">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="ca-owner" aria-label="Owner">
          <SelectValue placeholder="Choose who fixes it" />
        </SelectTrigger>
        <SelectContent>
          {users.filter(canOwnAction).map((u) => (
            <SelectItem key={u.id} value={u.id}>
              {u.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function ActionForm({ supplier = "", problem = "", source }: ActionStart) {
  const { can, users } = useSession();
  const router = useRouter();
  const { ctx } = useActor();
  const m = useMasters();
  const create = actionHooks.useCreate();
  // Stays set after a save, so a click that lands before the next page shows makes nothing.
  const made = useRef(false);
  const [supplierId, setSupplier] = useState(supplier);
  const [what, setWhat] = useState(problem);
  const [ownerId, setOwner] = useState("");
  const [dueOn, setDue] = useState("");
  const [error, setError] = useState<string>();
  const back = { label: "Corrective actions", href: "/making/actions" };

  if (!can("inspection.manage")) {
    return <ReadOnlyNotice back={{ label: "Back to corrective actions", href: back.href }} description="Only quality control, sourcing or the founder can open a corrective action." />;
  }

  const save = async () => {
    if (made.current) return;
    const done = await serial(async () => {
      const existing = (await actionRepo.list({ pageSize: 10_000 })).items;
      const r = openAction({ supplierId, problem: what, ownerId, dueOn, source }, ctx(), existing, users);
      return r.ok ? { ok: true as const, row: await create.mutateAsync(r.patch) } : r;
    }).catch((e: { message?: string }) => ({ ok: false as const, error: e.message || "The action could not be saved." }));
    if (!done.ok) return setError(done.error);
    made.current = true;
    toast(`${done.row.number} is opened.`);
    router.push(recordHref("actions", done.row.id));
  };

  return (
    <FormScreen eyebrow="Making" title="New corrective action" back={back} onSubmit={save} pending={create.isPending} submitLabel="Open action" cancelHref={back.href}>
      {source ? <p className="text-sm text-muted-foreground">From: {SOURCE_LABELS[source.type].toLowerCase()}</p> : null}
      <Field label="Supplier" htmlFor="ca-supplier">
        <Select value={supplierId} onValueChange={setSupplier}>
          <SelectTrigger id="ca-supplier" aria-label="Supplier">
            <SelectValue placeholder="Choose a supplier" />
          </SelectTrigger>
          <SelectContent>
            {m.suppliers.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="What is wrong" htmlFor="ca-problem">
        <Textarea id="ca-problem" value={what} onChange={(e) => setWhat(e.target.value)} />
      </Field>
      <OwnerSelect value={ownerId} onChange={setOwner} />
      <Field label="Due date" htmlFor="ca-due">
        <Input id="ca-due" type="date" min={localToday()} value={dueOn} onChange={(e) => setDue(e.target.value)} />
      </Field>
      {error ? <FieldError>{error}</FieldError> : null}
    </FormScreen>
  );
}
