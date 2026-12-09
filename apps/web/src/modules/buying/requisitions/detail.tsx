"use client";

import {
  Button,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  EmptyState,
  HistoryTimeline,
  Skeleton,
  Stepper,
  formatDate,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { can as canDo } from "@/src/data/permissions";
import { PageHeader } from "@/src/shell/page-header";

import { quoteHooks } from "../quotes/data";
import { useActor } from "./ctx";
import { requisitionHooks } from "./data";
import { transitionRequisition, type Requisition, type RequisitionStatus } from "./domain";
import { userName } from "./masters";
import { ReasonDialog, StateLine, timelineEntries } from "./shared";

const stepsFor = (s: RequisitionStatus): { steps: string[]; current: number } => {
  if (s === "rejected" || s === "withdrawn") return { steps: ["Draft", "Submitted", s === "rejected" ? "Rejected" : "Withdrawn"], current: 2 };
  const steps = ["Draft", "Submitted", "Approved", "Converted"];
  return { steps, current: steps.indexOf(s === "converted" ? "Converted" : s[0].toUpperCase() + s.slice(1)) };
};

const waiting: Partial<Record<RequisitionStatus, string>> = {
  draft: "Only the person who asked, or the founder, can send this for approval.",
  submitted: "Waiting for sourcing or the founder to approve it.",
  approved: "Waiting for sourcing to ask suppliers for quotes or to raise the order.",
};

export function RequisitionDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user, ctx } = useActor();
  const q = requisitionHooks.useOne(id);
  const update = requisitionHooks.useUpdate();
  const rfqs = quoteHooks.useList({ pageSize: 500, filters: { requisitionId: id } });

  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  const req = q.data;
  if (!req) {
    return (
      <EmptyState
        title="We could not find that requisition."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/buying/requisitions">Back to requisitions</Link>
          </Button>
        }
      />
    );
  }

  const allowed = (to: RequisitionStatus) => transitionRequisition(req, to, ctx(), { reason: "-" }).ok;

  const run = async (to: RequisitionStatus, message: string, opts: { reason?: string; via?: string } = {}, then?: () => void) => {
    const r = transitionRequisition(req, to, ctx(), opts);
    if (!r.ok) {
      toast(r.error);
      return;
    }
    await update.mutateAsync({ id: req.id, patch: r.patch });
    toast(message);
    then?.();
  };

  const { steps, current } = stepsFor(req.status);
  const rfq = rfqs.data?.items[0];
  const canBuy = allowed("converted");
  const hasAction = allowed("submitted") || allowed("approved") || allowed("withdrawn") || (canBuy && canDo(user, "po.raise"));

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={req.reason}
        subtitle={`Asked by ${userName(req.requestedBy)} · needed by ${formatDate(req.neededBy)}`}
        back={{ label: "Requisitions", href: "/buying/requisitions" }}
        actions={
          <>
            {req.status === "draft" && allowed("submitted") && (
              <Button onClick={() => void run("submitted", `${req.number} is with sourcing for approval.`)}>Send to sourcing for approval</Button>
            )}
            {req.status === "submitted" && allowed("approved") && (
              <>
                <ReasonDialog
                  trigger={<Button variant="destructive">Reject it</Button>}
                  title="Reject this requisition?"
                  description={`${userName(req.requestedBy)} will see your reason on the requisition.`}
                  confirmLabel="Reject the requisition"
                  onConfirm={(reason) => void run("rejected", `${req.number} is rejected.`, { reason })}
                />
                <Button onClick={() => void run("approved", `${req.number} is approved.`)}>Approve this requisition</Button>
              </>
            )}
            {req.status === "submitted" && allowed("withdrawn") && (
              <ConfirmDialog
                trigger={<Button variant="outline">Withdraw it</Button>}
                title="Withdraw this requisition?"
                description="It leaves the approval queue and cannot be sent again; start a new one if you still need it."
                confirmLabel="Withdraw it"
                destructive
                onConfirm={() => void run("withdrawn", `${req.number} is withdrawn.`)}
              />
            )}
            {req.status === "approved" && canBuy && (
              <>
                {canDo(user, "po.raise") && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      void run("converted", `${req.number} is now a purchase order to fill in.`, { via: "a purchase order" }, () =>
                        router.push(`/buying/purchase-orders/new?fromRequisition=${req.id}`),
                      )
                    }
                  >
                    Raise a purchase order
                  </Button>
                )}
                <Button asChild>
                  <Link href={`/buying/quotes/new?fromRequisition=${req.id}`}>Ask suppliers for quotes</Link>
                </Button>
              </>
            )}
          </>
        }
      />
      <StateLine status={req.status} number={req.number} />
      {!hasAction && waiting[req.status] && <p className="mt-2 text-sm text-muted-foreground">{waiting[req.status]}</p>}
      <div className="mt-6">
        <Stepper steps={steps} current={current} attention={req.status === "rejected"} aria-label="Where this requisition is" />
      </div>
      {req.status === "rejected" && req.rejectionReason && (
        <p className="mt-6 rounded-lg bg-attention p-4 text-sm text-attention-foreground">
          <strong>Rejected.</strong> {req.rejectionReason}
        </p>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <DataTable<Requisition["lines"][number]>
          caption={`${req.lines.length} ${req.lines.length === 1 ? "line" : "lines"} on ${req.number}`}
          data={req.lines}
          columns={[
            { accessorKey: "description", header: "Item" },
            {
              id: "qty",
              header: "Quantity",
              accessorFn: (l) => l.qty,
              cell: ({ row }) => formatQty(row.original.qty, row.original.uom),
              meta: { numeric: true },
            },
          ]}
        />
        <DetailPanel
          title="Details"
          items={[
            { label: "Asked by", value: userName(req.requestedBy) },
            { label: "Needed by", value: formatDate(req.neededBy) },
            { label: "Lines", value: req.lines.length },
            ...(rfq
              ? [{ label: "Quote request", value: <Link href={`/buying/quotes/${rfq.id}`} className="font-mono text-primary-text underline">{rfq.number}</Link> }]
              : []),
          ]}
        />
      </div>
      <HistoryTimeline className="mt-8 max-w-3xl" entries={timelineEntries(req.history)} />
    </>
  );
}
