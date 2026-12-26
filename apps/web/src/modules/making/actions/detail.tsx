"use client";

import { localToday } from "@enzi/domain/dates";
import { changeAction, checkAction, isLate, markDone, type CorrectiveAction, type CorrectiveActionPatch } from "@enzi/domain/production/corrective-action";
import type { Result } from "@enzi/domain/procurement/requisition";
import { Button, Card, CardContent, DetailPanel, Field, FieldError, HistoryTimeline, Input, StatusPill, Textarea, formatDate, toast } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { RecordGate } from "@/src/shell/record-gate";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { timelineEntries } from "../../buying/requisitions/shared";
import { serial } from "../tech-packs/data";
import { SOURCE_LABELS, STATUS_LABELS, STATUS_TONES, actionHooks, actionRepo, sourceHref } from "./data";
import { OwnerSelect } from "./form";

const back = { label: "Back to corrective actions", href: "/making/actions" };

/** Only what the user changed; the rest comes from the stored action, which may have moved on since the form opened. */
const edited = (c: { ownerId: string; dueOn: string; was: { ownerId: string; dueOn: string } }, fresh: CorrectiveAction) => ({
  ownerId: c.ownerId === c.was.ownerId ? fresh.ownerId : c.ownerId,
  dueOn: c.dueOn === c.was.dueOn ? fresh.dueOn : c.dueOn,
});

export function ActionDetail({ id }: { id: string }) {
  const q = actionHooks.useOne(id);
  return (
    <RecordGate id={id} isPending={q.isPending} record={q.data} noun="corrective action" back={back} loading={{ eyebrow: "Making", title: "Corrective action" }}>
      {(a) => <Body a={a} />}
    </RecordGate>
  );
}

function Body({ a }: { a: CorrectiveAction }) {
  const { can, users } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const update = actionHooks.useUpdate();
  const busy = useRef(false);
  const [fix, setFix] = useState("");
  const [newDue, setNewDue] = useState("");
  /** The owner and date being edited, and what the form opened with; undefined while it is closed. */
  const [change, setChange] = useState<{ ownerId: string; dueOn: string; was: { ownerId: string; dueOn: string } }>();
  const [error, setError] = useState<string>();

  /** The step is judged on the stored row, so a second click or another screen cannot repeat it. */
  const step = async (rule: (fresh: CorrectiveAction) => Result<CorrectiveActionPatch>, said: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await serial(async () => {
        const result = rule((await actionRepo.get(a.id)) ?? a);
        if (result.ok) await update.mutateAsync({ id: a.id, patch: result.patch });
        return result;
      }).catch((e: { message?: string }) => ({ ok: false as const, error: e.message || "The action could not be saved." }));
      if (!r.ok) return setError(r.error);
      setChange(undefined);
      setError(undefined);
      setFix("");
      setNewDue("");
      toast(said);
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <PageHeader eyebrow="Making" title={`Corrective action ${a.number}`} subtitle={m.supplierName(a.supplierId)} back={{ label: "Corrective actions", href: back.href }} />
      <p className="mt-3 flex items-center gap-2 text-sm">
        <StatusPill tone={STATUS_TONES[a.status]}>{STATUS_LABELS[a.status]}</StatusPill>
        {isLate(a, localToday()) ? <StatusPill tone="red">Late</StatusPill> : null}
      </p>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardContent className="flex flex-col gap-3 pt-6 text-sm">
              <h2 className="font-display text-base font-semibold">What is wrong</h2>
              <p>{a.problem}</p>
              {a.status !== "open" && a.fix ? (
                <>
                  <h2 className="font-display text-base font-semibold">What was fixed</h2>
                  <p>{a.fix}</p>
                </>
              ) : null}
              {a.status === "open" && can("inspection.manage") ? (
                <>
                  <Field label="What was fixed" htmlFor="ca-fix">
                    <Textarea id="ca-fix" value={fix} onChange={(e) => setFix(e.target.value)} />
                  </Field>
                  <Button className="self-start" loading={update.isPending} onClick={() => void step((fresh) => markDone(fresh, fix, ctx()), `${a.number} is marked done.`)}>
                    Mark done
                  </Button>
                  {change ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <OwnerSelect value={change.ownerId} onChange={(ownerId) => setChange({ ...change, ownerId })} />
                      <Field label="Due date" htmlFor="ca-due">
                        <Input id="ca-due" type="date" value={change.dueOn} onChange={(e) => setChange({ ...change, dueOn: e.target.value })} />
                      </Field>
                      <Button loading={update.isPending} onClick={() => void step((fresh) => changeAction(fresh, edited(change, fresh), ctx(), users), `${a.number} is changed.`)}>
                        Save change
                      </Button>
                      <Button variant="ghost" onClick={() => { setChange(undefined); setError(undefined); }}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button variant="outline" className="self-start" onClick={() => setChange({ ownerId: a.ownerId, dueOn: a.dueOn, was: a })}>
                      Change owner or date
                    </Button>
                  )}
                </>
              ) : null}
              {a.status === "done" ? (
                can("inspection.record") ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <Button loading={update.isPending} onClick={() => void step((fresh) => checkAction(fresh, true, ctx()), `${a.number} is closed.`)}>
                      Fixed: close it
                    </Button>
                    <Field label="New due date" htmlFor="ca-new-due">
                      <Input id="ca-new-due" type="date" min={localToday()} value={newDue} onChange={(e) => setNewDue(e.target.value)} />
                    </Field>
                    <Button variant="outline" loading={update.isPending} onClick={() => void step((fresh) => checkAction(fresh, false, ctx(), newDue), `${a.number} is open again.`)}>
                      Not fixed: reopen
                    </Button>
                  </div>
                ) : (
                  <p className="text-muted-foreground">Waiting for quality control to check it.</p>
                )
              ) : null}
              {error ? <FieldError>{error}</FieldError> : null}
            </CardContent>
          </Card>
          <HistoryTimeline className="max-w-3xl" title="History" entries={timelineEntries(a.history)} />
        </div>
        <DetailPanel
          title="Details"
          items={[
            { label: "Supplier", value: m.supplierName(a.supplierId) },
            { label: "Owner", value: users.find((u) => u.id === a.ownerId)?.name ?? a.ownerId },
            { label: "Due", value: formatDate(a.dueOn) },
            ...(a.source
              ? [{ label: "From", value: <Link href={sourceHref(a.source)} className="text-primary-text underline">{SOURCE_LABELS[a.source.type]}</Link> }]
              : []),
          ]}
        />
      </div>
    </>
  );
}
