"use client";

import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DetailPanel,
  EmptyState,
  HistoryTimeline,
  Skeleton,
  Stepper,
  formatDate,
  formatDateTime,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { can as canDo } from "@/src/data/permissions";
import { PageHeader } from "@/src/shell/page-header";

import { useActor } from "../requisitions/ctx";
import { approveSample, awaitingSlot, canActOnSlot, markSampleReceived, newSampleRound, rejectSample, SAMPLE_SLOTS, type Sample, type SamplePatch, type SampleSlot } from "@enzi/domain/procurement/sample";
import { isBuyer } from "@enzi/domain/procurement/requisition";
import { roleName, useMasters } from "../masters";
import { ReasonDialog, StateLine, timelineEntries } from "../requisitions/shared";
import { sampleHooks, sampleRepo, sampleState } from "./data";
import { recordHref } from "@/src/shell/links";

const stepsFor = (s: Sample): { steps: string[]; current: number } => {
  if (s.status === "rejected") return { steps: ["Requested", "Received", "Rejected"], current: 2 };
  const steps = ["Requested", "Received", "Designer approval", "Founder approval"];
  return { steps, current: { requested: 0, received: 2, "designer-approved": 3, approved: 3 }[s.status] ?? 0 };
};

function SlotCard({ sample, slot, children }: { sample: Sample; slot: SampleSlot; children?: React.ReactNode }) {
  const done = sample.approvals[slot];
  const rejected = sample.rejection?.slot === slot ? sample.rejection : undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{slot === "designer" ? "Designer approval" : "Founder approval"}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {done ? (
          <p>
            Approved by {done.by} on {formatDateTime(done.at)}.{done.note ? ` “${done.note}”` : ""}
          </p>
        ) : rejected ? (
          <p>
            Rejected by {rejected.by} on {formatDateTime(rejected.at)}: {rejected.reason}
          </p>
        ) : awaitingSlot(sample) === slot ? (
          <p className="text-muted-foreground">Waiting for {roleName(slot)}, the {slot}.</p>
        ) : (
          <p className="text-muted-foreground">
            {sample.status === "requested" ? "Opens once the sample has arrived." : "Not needed; the sample was rejected earlier."}
          </p>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

export function SampleDetail({ id }: { id: string }) {
  const { materialLabel, supplierName } = useMasters();
  const router = useRouter();
  const { user, ctx } = useActor();
  const q = sampleHooks.useOne(id);
  const update = sampleHooks.useUpdate();
  const create = sampleHooks.useCreate();
  const previous = sampleHooks.useOne(q.data?.previousSampleId);
  const everyone = sampleHooks.useList({ pageSize: 500 });

  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  const s = q.data;
  if (!s) {
    return (
      <EmptyState
        title="We could not find that sample."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/samples">Back to samples</Link>
          </Button>
        }
      />
    );
  }

  const apply = async (r: { ok: true; patch: SamplePatch } | { ok: false; error: string }, message: string) => {
    if (!r.ok) {
      toast(r.error);
      return;
    }
    await update.mutateAsync({ id: s.id, patch: r.patch });
    toast(message);
  };

  const newRound = async () => {
    const everySample = (await sampleRepo.list({ pageSize: 10_000 })).items;
    const r = newSampleRound(s, ctx(), everySample.map((x) => x.number), everySample);
    if (!r.ok) {
      toast(r.error);
      return;
    }
    const made = await create.mutateAsync(r.patch);
    toast(`${made.number} is asked for as round ${made.round}.`);
    router.push(recordHref("samples", made.id));
  };

  const nextRound = everyone.data?.items.find((x) => x.previousSampleId === s.id);
  const open = awaitingSlot(s);
  const mayAct = (slot: SampleSlot) => open === slot && canDo(user, "sample.approve") && canActOnSlot(user, slot);
  const { steps, current } = stepsFor(s);
  const title = `${materialLabel(s.materialId)} from ${supplierName(s.supplierId)}, round ${s.round}`;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={title}
        subtitle={
          s.status === "approved"
            ? "Both approvals are in, so this material can go into bulk orders."
            : s.status === "rejected"
              ? "This round was rejected; the mill needs to send a new one."
              : "Bulk production waits until the designer and the founder have both approved."
        }
        back={{ label: "Samples", href: "/buying/samples" }}
        actions={
          <>
            {s.status === "requested" && isBuyer(user) && (
              <Button onClick={() => void apply(markSampleReceived(s, ctx()), `${s.number} is marked as received.`)}>
                The sample has arrived
              </Button>
            )}
            {s.status === "rejected" && isBuyer(user) && everyone.isSuccess && !nextRound && (
              <Button loading={create.isPending} onClick={() => void newRound()}>
                Ask for round {s.round + 1}
              </Button>
            )}
          </>
        }
      />
      <StateLine status={sampleState(s)} number={s.number} />
      <div className="mt-6">
        <Stepper steps={steps} current={current} attention={s.status === "rejected"} aria-label="Where this sample is" />
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {SAMPLE_SLOTS.map((slot) => (
          <SlotCard key={slot} sample={s} slot={slot}>
            {mayAct(slot) && (
              <div className="flex gap-2">
                <Button onClick={() => void apply(approveSample(s, slot, ctx()), `${s.number} is approved as ${slot}.`)}>
                  Approve as {slot}
                </Button>
                <ReasonDialog
                  trigger={<Button variant="destructive">Reject it</Button>}
                  title="Reject this sample?"
                  description="The reason goes to sourcing so the mill knows what to fix."
                  confirmLabel="Reject the sample"
                  onConfirm={(reason) => void apply(rejectSample(s, slot, reason, ctx()), `${s.number} is rejected.`)}
                />
              </div>
            )}
          </SlotCard>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section>
          <h2 className="mb-2 font-display text-base font-semibold">Photos</h2>
          <div className="grid grid-cols-3 gap-3">
            {["Front", "Back", "Close-up"].map((label) => (
              <div key={label} className="flex aspect-[4/3] items-end rounded-lg bg-muted p-2 text-xs text-muted-foreground">
                {label} · no photo yet
              </div>
            ))}
          </div>
        </section>
        <DetailPanel
          title="Details"
          items={[
            { label: "Material", value: materialLabel(s.materialId) },
            { label: "Supplier", value: supplierName(s.supplierId) },
            { label: "Round", value: s.round },
            { label: "Asked for", value: formatDate(s.requestedAt) },
            ...(nextRound
              ? [{ label: "Next round", value: <Link href={recordHref("samples", nextRound.id)} className="font-mono text-primary-text underline">{nextRound.number}</Link> }]
              : []),
            ...(previous.data
              ? [{ label: "Earlier round", value: <Link href={recordHref("samples", previous.data.id)} className="font-mono text-primary-text underline">{previous.data.number}</Link> }]
              : []),
            ...(s.note ? [{ label: "Note", value: s.note }] : []),
          ]}
        />
      </div>
      <HistoryTimeline className="mt-8 max-w-3xl" entries={timelineEntries(s.history)} />
    </>
  );
}
