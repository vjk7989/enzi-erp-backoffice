"use client";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  FactCell,
  FactRow,
  HistoryTimeline,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Stepper,
  StatusPill,
  Swatch,
  Textarea,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  toast,
} from "@enzi/ui";
import { Clock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { nextNumber } from "@enzi/domain";
import { receiptHooks } from "../receipts/data";
import { incomingHooks } from "../shipments/data";
import { invoiceHooks, INVOICE_LABELS } from "../invoices/data";
import { InvoiceStatusPill } from "../invoices/ui";
import { can } from "@enzi/domain/access";
import { canPostReceipt } from "@enzi/domain/procurement/receipt";
import { canRaiseReturn, nextReturnNumber, penaltyLine, raisedHistory } from "@enzi/domain/procurement/return-note";
import { latePenalty } from "@enzi/domain/procurement/contract";
import { contractHooks } from "../contracts/data";
import { ALL_ROWS as RETURN_ROWS, returnHooks, returnRepo } from "../returns/data";
import { canMatchInvoice, invoiceSubtotal } from "@enzi/domain/procurement/supplier-invoice";
import { sampleHooks } from "../samples/data";
import { localToday } from "@enzi/domain/dates";
import { ALL_ROWS, issueToFactory, poHooks, poPrefix, poRepo } from "./data";
import { useQueryClient } from "@tanstack/react-query";
import { applyTransition, attentionKind, cancelOrder, netRate, CANCEL_REASON_LABELS, CHANGE_REASON_LABELS, lineSubtotal, type CancelInput, decideApproval, submitOrSend, canReceive, canRaise, isCommitted, canTransition, isEditable, daysPast, isLate, LATE_REASONS, LATE_REASON_LABELS, recordLateReason, type LateReason, lineDifference, lineDifferenceValue, lineRemaining, poStatusLabel, approvalDocument, isJobWork, isService, confirmDone, poLifecycle, poTotals, sampleGateBlocks, type PoLine, type PoStatus, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { formatRate, materialLabel, moneyText, poTitle, UNIT_WORD } from "./format";
import { useMasters, userName } from "../masters";
import { Money, PoStatusPill, swatchOf, type Columns } from "./ui";
import { editHref, printHref, recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";
import type { ApprovalAction } from "@enzi/domain/procurement/approvals";
import { Attachments } from "../attachments";
import { SendDialog, SentLog } from "../send-dialog";
import { CancelOrderDialog } from "./cancel-dialog";
import { IssueMaterialsDialog, WorkOrderComponents } from "./work-order-panel";
import { ConfirmDoneDialog } from "./service-panel";
import { canIssueMaterials } from "@enzi/domain/procurement/work-order";
import { ApprovalPanel } from "../../approvals/approval-panel";
import { useActingUser, useApprovalRules } from "../../approvals/data";
import { budgetUse, overBudgetReason } from "@enzi/domain/procurement/budget";
import { BudgetMeter, useBudgetLabels } from "./budget-meter";
import { AdvancePanel } from "./advance-panel";

type Step = { to: PoStatus; label: (supplier: string) => string; done: (supplier: string) => string };

/** Work orders: release, then (after the first issue) start work; confirmed and shipped do not apply. */
const NEXT_STEP_WORK_ORDER: Partial<Record<PoStatus, Step>> = {
  draft: { to: "sent", label: (s) => `Release to ${s}`, done: (s) => `Released to ${s}.` },
  "materials-issued": { to: "in-production", label: () => "Start work", done: () => "Work started." },
  received: { to: "closed", label: () => "Close the order", done: () => "Order closed." },
};

/** Service orders: sent, then "Confirm done" (a dialog) instead of confirmed, in production and shipped. */
const NEXT_STEP_SERVICE: Partial<Record<PoStatus, Step>> = {
  draft: { to: "sent", label: (s) => `Send to ${s}`, done: (s) => `Sent to ${s}.` },
  received: { to: "closed", label: () => "Close the order", done: () => "Order closed." },
};

const NEXT_STEP: Partial<Record<PoStatus, Step>> = {
  draft: { to: "sent", label: (s) => `Send to ${s}`, done: (s) => `Sent to ${s}.` },
  sent: { to: "confirmed", label: () => "Mark confirmed", done: (s) => `Marked as confirmed by ${s}.` },
  confirmed: { to: "in-production", label: () => "Mark in production", done: () => "Moved into production." },
  "in-production": { to: "shipped", label: () => "Mark shipped", done: () => "Marked as shipped." },
  received: { to: "closed", label: () => "Close the order", done: () => "Order closed." },
};

type Confirm = "accept" | "delete";

export function PurchaseOrderDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user } = useSession();
  const m = useMasters();
  const { data: invoiceRows } = invoiceHooks.useList({ pageSize: 100, filters: { poId: id } });
  const { data: sampleRows } = sampleHooks.useList({ pageSize: 10_000 });
  const { data: po, isLoading } = poHooks.useOne(id);
  const { data: receipts } = receiptHooks.useList({ filters: { poId: id }, pageSize: 100 });
  const update = poHooks.useUpdate();
  const copying = useRef(false);
  const create = poHooks.useCreate();
  const remove = poHooks.useRemove();
  const { rules, loading: rulesLoading } = useApprovalRules();
  const acting = useActingUser();
  const { budgets, label: budgetLabel } = useBudgetLabels();
  const { data: allPoRows } = poHooks.useList(ALL_ROWS);
  const { data: incomingRows } = incomingHooks.useList(ALL_ROWS);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  const penaltyStarted = useRef(false);
  const issueStarted = useRef(false);
  const qc = useQueryClient();
  const { data: contractRows } = contractHooks.useList({ pageSize: 500 });
  const { data: returnRows } = returnHooks.useList(RETURN_ROWS);
  const createReturn = returnHooks.useCreate();

  const back = { label: "Buying · Purchase orders", href: "/buying/purchase-orders" };

  if (isLoading || m.loading || rulesLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!po) {
    return (
      <div className="flex flex-col gap-4">
        <EmptyState
          title="We can't find that purchase order."
          description="It may have been deleted, or the link is out of date."
          action={
            <Button asChild variant="outline">
              <Link href={back.href}>Back to purchase orders</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const supplier = m.supplier(po.supplierId);
  const supplierName = supplier?.name ?? "the supplier";
  const today = localToday();
  const totals = poTotals(po);
  const kind = attentionKind(po, today);
  const late = isLate(po, today);
  const raiser = canRaise(user);
  const posted = (receipts?.items ?? []).filter((r) => r.status === "posted").sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
  const lastReceipt = posted[0];
  const where = m.location(lastReceipt?.locationId ?? po.deliverToId)?.name ?? "the delivery address";
  const stamp = () => new Date().toISOString();

  const save = async (next: PurchaseOrder, message: string) => {
    try {
      await update.mutateAsync({ id: po.id, patch: { status: next.status, history: next.history, approval: next.approval, ...(next.cancellation !== po.cancellation ? { lines: next.lines, cancellation: next.cancellation } : {}), ...(next.issues !== po.issues ? { issues: next.issues } : {}) } });
      toast(message);
    } catch (e) {
      toastFailure(e);
    }
  };

  const cancel = (input: CancelInput) => {
    setCancelling(false);
    try {
      void save(cancelOrder(po, input, user, stamp()), po.status === "partly-received" ? "The rest of the order is cancelled." : "Order cancelled.");
    } catch (e) {
      toastFailure(e);
    }
  };

  const recordLate = async (input: { reason: LateReason["reason"]; note?: string }) => {
    try {
      const next = recordLateReason(po, input, user, stamp(), today);
      await update.mutateAsync({ id: po.id, patch: { late: next.late, history: next.history } });
      setLateOpen(false);
      toast("The late reason is recorded.");
    } catch (e) {
      toastFailure(e);
    }
  };

  // The contract in force with this supplier on the order date, if it has penalty terms.
  const contract = (contractRows?.items ?? []).filter((c) => c.supplierId === po.supplierId && c.startDate <= po.orderDate && po.orderDate <= c.endDate && (c.latePenaltyPctPerWeek ?? 0) > 0).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const isPenalty = (n: { poId: string; type: string; lines: { description: string }[] }) => n.poId === po.id && n.type === "debit-note" && n.lines.some((l) => l.description.startsWith("Late delivery penalty"));
  const penaltyNote = (returnRows?.items ?? []).find(isPenalty);
  const penaltyAmount = lastReceipt && contract ? latePenalty(po, contract, lastReceipt.receivedOn) : 0;
  const raisePenalty = async () => {
    if (!lastReceipt || !contract || penaltyStarted.current || penaltyNote || !canRaiseReturn(user)) return;
    penaltyStarted.current = true;
    try {
      const days = Math.max(...po.lines.map((l) => daysPast(l.dueDate, lastReceipt.receivedOn)));
      // Read at save: another tab may have raised a note since this screen loaded.
      const fresh = (await returnRepo.list(RETURN_ROWS)).items;
      const already = fresh.find(isPenalty);
      if (already) {
        toast(`A late delivery penalty was already raised for this order (${already.number}).`);
        return;
      }
      const number = nextReturnNumber("debit-note", fresh.map((n) => n.number));
      const row = await createReturn.mutateAsync({
        number,
        type: "debit-note",
        supplierId: po.supplierId,
        poId: po.id,
        receiptId: lastReceipt.id,
        lines: [penaltyLine(penaltyAmount, days)],
        reason: `Late delivery penalty on ${po.number} under ${contract.title}.`,
        currency: po.currency,
        fxRate: po.fxRate,
        status: "raised",
        raisedOn: today,
        history: [raisedHistory({ user, at: stamp() }, { type: "debit-note", number })],
      });
      toast(`${row.number} is raised.`);
    } catch (e) {
      toastFailure(e);
    } finally {
      penaltyStarted.current = false;
    }
  };

  const moveTo = (to: PoStatus, message: string, text?: string) => save(applyTransition(po, to, user, stamp(), text), message);

  // Throws a plain message the dialog shows; nothing is written when it does.
  const issue = async (lines: { materialId: string; qty: number; lotId?: string }[], note: string, fromLocationId: string) => {
    if (issueStarted.current) return;
    issueStarted.current = true;
    try {
      await issueToFactory({ poId: po.id, lines, fromLocationId, factoryLocationId: m.supplier(po.supplierId)?.locationId, user, at: stamp(), note });
      await qc.invalidateQueries();
      setIssuing(false);
      toast("Materials issued.");
    } finally {
      issueStarted.current = false;
    }
  };

  const jobWork = isJobWork(po);
  const service = isService(po);
  const step = (jobWork ? NEXT_STEP_WORK_ORDER : service ? NEXT_STEP_SERVICE : NEXT_STEP)[po.status];
  const canConfirmDone = service && (po.status === "sent" || po.status === "partly-received") && can(user, "po.transition");
  // Read at confirm: another tab may have confirmed work since this screen loaded. Throws a plain message the dialog shows.
  const markDone = async (done: { lineId: string; qty: number }[], note: string) => {
    const fresh = (await poRepo.list({ pageSize: 10_000 })).items.find((p) => p.id === po.id) ?? po;
    const next = confirmDone(fresh, done, user, stamp(), note);
    await update.mutateAsync({ id: po.id, patch: { lines: next.lines, status: next.status, history: next.history } });
    setDoneOpen(false);
    toast(`Work confirmed on ${po.number}.`);
  };
  const runStep = () => {
    if (!step) return;
    if (step.to === "confirmed") {
      const blocked = sampleGateBlocks(
        po,
        (mid) => !!m.material(mid)?.needsSample,
        // An approved sample for the material, from this order's supplier or any other.
        (mid) => (sampleRows?.items ?? []).some((x) => x.status === "approved" && x.materialId === mid),
      );
      if (blocked.length > 0) {
        const names = blocked.map((b) => materialLabel(m.material(b))).join(", ");
        toast(`${names} needs an approved sample before this order can be confirmed.`);
        return;
      }
    }
    if (po.status === "draft") {
      // A rule may turn "send" into "ask for approval first".
      const budget = budgets.find((b) => b.id === po.budgetId);
      const overBudget = budget ? overBudgetReason(budgetLabel(budget), budgetUse(budget, allPoRows?.items ?? [], po)) : undefined;
      const next = submitOrSend(po, rules, user, stamp(), (mid) => m.material(mid)?.kind, overBudget);
      void save(next, next.status === "sent" ? step.done(supplierName) : `${po.number} is waiting for approval.`);
      return;
    }
    void moveTo(step.to, step.done(supplierName));
  };

  const act = (action: ApprovalAction) => {
    try {
      const next = decideApproval(po, action, acting, stamp());
      const said = { approve: next.status === "sent" ? `Approved and ${jobWork ? "released" : "sent"} to ${supplierName}.` : "Approved. It moves to the next level.", reject: "Rejected. The order is back to draft.", return: "Returned. The order is back to draft.", withdraw: "Withdrawn. The order is back to draft." }[action.type];
      void save(next, said);
    } catch (e) {
      toastFailure(e);
    }
  };

  const poBudget = budgets.find((b) => b.id === po.budgetId);
  const shortLines = po.lines.filter((l) => l.receivedQty > 0 && lineRemaining(l) > 0);
  const shortValue = shortLines.reduce((s, l) => s + lineRemaining(l) * netRate(l), 0);
  const shortTax = shortLines.reduce((s, l) => s + (lineRemaining(l) * netRate(l) * l.taxPct) / 100, 0);

  const duplicate = async () => {
    if (copying.current) return;
    copying.current = true;
    try {
      await copyOrder();
    } finally {
      copying.current = false;
    }
  };
  const copyOrder = async () => {
    const copy = await create.mutateAsync({
      number: nextNumber(poPrefix(po.companyId), (await poRepo.list({ pageSize: 10_000 })).items.map((p) => p.number)),
      status: "draft",
      ...(jobWork ? { kind: "job-work" as const, components: po.components } : {}),
      ...(service ? { kind: "service" as const } : {}),
      companyId: po.companyId,
      supplierId: po.supplierId,
      deliverToId: po.deliverToId,
      currency: po.currency,
      fxRate: po.fxRate,
      paymentTerms: po.paymentTerms,
      purpose: po.purpose,
      ownerId: user.id,
      orderDate: today,
      lines: po.lines.map(({ cancelledQty: _cancelled, ...l }) => ({ ...l, id: crypto.randomUUID(), receivedQty: 0, invoicedQty: 0 })),
      charges: po.charges,
      notes: po.notes,
      history: [{ at: stamp(), by: user.name, text: `Copied from ${po.number}` }],
    });
    toast(`Copied into a new draft, ${copy.number}.`);
    router.push(recordHref("purchase-orders", copy.id));
  };

  const deleteDraft = async () => {
    await remove.mutateAsync(po.id);
    toast("Draft deleted.");
    router.push(back.href);
  };

  const CONFIRMS: Record<Confirm, { title: string; description: string; label: string; destructive: boolean; run: () => void }> = {
    accept: {
      title: "Accept the short delivery?",
      description: "The order closes with what has arrived. Nothing more is expected from the supplier.",
      label: "Accept the short delivery",
      destructive: false,
      run: () => void moveTo("closed", "Short delivery accepted. The order is closed.", "Accepted the short delivery"),
    },
    delete: {
      title: "Delete this draft?",
      description: "The draft is removed for good. Nothing has been sent to the supplier.",
      label: "Delete the draft",
      destructive: true,
      run: () => void deleteDraft(),
    },
  };
  const dialog = CONFIRMS[confirm ?? "accept"];

  const receiveHref = `/buying/receipts/new?po=${po.id}`;
  const canCloseRemainder = po.status === "partly-received" && canTransition(po, "closed", user);
  const canCancel = canTransition(po, "cancelled", user);
  const showCard = kind !== null;
  const stepAllowed = step && canTransition(po, step.to, user);
  const incoming = (incomingRows?.items ?? []).filter((s) => s.lines.some((l) => l.poId === po.id));
  const canPlanShipment = can(user, "po.transition") && canReceive(po);
  const canRecordInvoice = canMatchInvoice(user) && po.lines.some((l) => l.receivedQty > 0) && po.status !== "cancelled";
  const receiveAllowed = canReceive(po) && canPostReceipt(user);

  /* ---------- decision card ---------- */
  const first = shortLines[0];
  const card = (() => {
    if (kind === "short") {
      const one = shortLines.length === 1 ? first : undefined;
      const unit = one?.uom ?? "";
      const date = lastReceipt ? ` on ${formatDate(lastReceipt.receivedOn)}` : "";
      const invoiced = one && one.invoicedQty > one.receivedQty ? ` ${supplierName} invoiced ${formatQty(one.invoicedQty, unit)}.` : "";
      return {
        title: one ? `${formatQty(lineRemaining(one), unit)} did not arrive` : `${shortLines.length} lines arrived short`,
        deadline: "Decide by 18:00 today",
        body: `${one ? `${where} received ${formatQty(one.receivedQty, unit)} of ${formatQty(one.qty, unit)}${date}.` : `${where} has received part of this order.`}${invoiced} A credit note would be ${moneyText(shortValue, po)} plus ${moneyText(shortTax, po)} tax, ${moneyText(shortValue + shortTax, po)} in all.`,
        facts: one ? (
          <FactRow className="max-w-lg">
            <FactCell label="Ordered" value={formatQty(one.qty, unit)} />
            <FactCell label="Received" value={formatQty(one.receivedQty, unit)} />
            <FactCell label="Short by" value={formatQty(lineRemaining(one), unit)} sub={moneyText(shortValue, po)} highlight />
          </FactRow>
        ) : null,
        actions: (
          <>
            {canRaiseReturn(user) ? (
              <Button asChild>
                <Link href={`/buying/returns/new?po=${po.id}&kind=short`}>Ask for a credit note</Link>
              </Button>
            ) : null}
            {canCloseRemainder ? (
              <Button variant="outline" onClick={() => setConfirm("accept")}>
                Accept the short delivery
              </Button>
            ) : null}
            {receiveAllowed ? (
              <Button variant="ghost" asChild>
                <Link href={receiveHref}>Record a delivery</Link>
              </Button>
            ) : null}
          </>
        ),
      };
    }
    if (kind === "over") {
      const over = po.lines.find((l) => l.receivedQty > l.qty)!;
      return {
        title: `${formatQty(lineDifference(over), over.uom)} more than ordered arrived`,
        deadline: undefined,
        body: `${where} received ${formatQty(over.receivedQty, over.uom)} against ${formatQty(over.qty, over.uom)} ordered, within the ${over.tolerancePct}% this line allows. The extra is worth ${moneyText(lineDifferenceValue(over), po)}.`,
        facts: null,
        actions: canTransition(po, "closed", user) ? <Button onClick={() => void moveTo("closed", "Order closed.")}>Close the order</Button> : null,
      };
    }
    if (kind === "late") {
      const due = po.lines.filter((l) => lineRemaining(l) > 0).map((l) => l.dueDate).sort()[0];
      return {
        title: `${supplierName} is late with this order`,
        deadline: undefined,
        body: `It was due ${formatDate(due)} and has not fully arrived. ${po.lines.filter((l) => lineRemaining(l) > 0).map((l) => formatQty(lineRemaining(l), l.uom)).join(" · ")} still to come.`,
        facts: null,
        actions: (
          <>
            {receiveAllowed ? (
              <Button asChild>
                <Link href={receiveHref}>Record a delivery</Link>
              </Button>
            ) : null}
            {raiser && isEditable(po) ? (
              <Button variant="outline" asChild>
                <Link href={editHref("purchase-orders", po.id)}>Change the dates</Link>
              </Button>
            ) : null}
          </>
        ),
      };
    }
    return null;
  })();

  /* ---------- lines table ---------- */
  const lineColumns: Columns<PoLine> = [
    {
      id: "line",
      header: "Line",
      accessorFn: (l) => materialLabel(m.material(l.materialId)),
      cell: ({ row }) => {
        const mat = m.material(row.original.materialId);
        return (
          <span className="flex items-center gap-3 py-1.5">
            <Swatch color={swatchOf(mat?.colour)} size={28} />
            <span className="flex flex-col">
              <span className="font-semibold">{mat ? `${mat.name}${mat.colour ? ` · ${mat.colour}` : ""}` : "Unknown material"}</span>
              <span className="text-xs text-muted-foreground">
                {formatRate(row.original.rate, po.currency)} a {UNIT_WORD[row.original.uom]}
                {mat?.gsm ? ` · ${mat.gsm} GSM` : ""}
              </span>
            </span>
          </span>
        );
      },
    },
    { id: "ordered", header: "Ordered", accessorFn: (l) => l.qty, cell: ({ row }) => formatQty(row.original.qty, row.original.uom), meta: { numeric: true } },
    { id: "received", header: "Received", accessorFn: (l) => l.receivedQty, cell: ({ row }) => formatQty(row.original.receivedQty, row.original.uom), meta: { numeric: true } },
    { id: "invoiced", header: "Invoiced", accessorFn: (l) => l.invoicedQty, cell: ({ row }) => formatQty(row.original.invoicedQty, row.original.uom), meta: { numeric: true } },
    ...(po.lines.some((l) => l.discountPct)
      ? [
          { id: "discount", header: "Discount", accessorFn: (l: PoLine) => l.discountPct ?? 0, cell: ({ row }: { row: { original: PoLine } }) => (row.original.discountPct ? `${row.original.discountPct}%` : "—"), meta: { numeric: true } },
          { id: "net", header: "Net amount", accessorFn: (l: PoLine) => lineSubtotal(l), cell: ({ row }: { row: { original: PoLine } }) => formatMoney(lineSubtotal(row.original), po.currency), meta: { numeric: true } },
        ]
      : []),
    ...(po.lines.some((l) => l.cancelledQty)
      ? [{ id: "cancelled", header: "Cancelled", accessorFn: (l: PoLine) => l.cancelledQty ?? 0, cell: ({ row }: { row: { original: PoLine } }) => (row.original.cancelledQty ? formatQty(row.original.cancelledQty, row.original.uom) : "—"), meta: { numeric: true } }]
      : []),
    {
      id: "difference",
      header: "Difference",
      accessorFn: (l) => lineDifference(l),
      cell: ({ row }) => {
        const l = row.original;
        const d = lineDifference(l);
        return l.receivedQty === 0 || d === 0 ? "—" : `${formatQty(d, l.uom)} · ${formatMoney(Math.abs(lineDifferenceValue(l)), po.currency)}`;
      },
      meta: { numeric: true, highlight: (l) => l.receivedQty > 0 && lineDifference(l) !== 0 },
    },
  ];

  const worstQc = (() => {
    const states = posted.flatMap((r) => r.lines.map((l) => l.qc));
    for (const s of ["held", "rejected", "awaiting-inspection", "passed"] as const) if (states.includes(s)) return s;
    return undefined;
  })();
  const QC_LABEL = { held: "Held", rejected: "Rejected", "awaiting-inspection": "Awaiting inspection", passed: "Passed" } as const;
  const QC_TONE = { held: "amber", rejected: "red", "awaiting-inspection": "neutral", passed: "green" } as const;
  const received = po.lines.reduce((s, l) => s + l.receivedQty, 0);
  const invoiced = po.lines.reduce((s, l) => s + l.invoicedQty, 0);
  const uom = po.lines[0].uom;
  const dueFirst = po.lines.map((l) => l.dueDate).sort()[0];

  const lifecycle = poLifecycle(po);
  const stepIndex = lifecycle.indexOf(po.status === "pending-approval" ? "draft" : po.status);
  const showApproval = !!po.approval && (po.status === "pending-approval" || (po.status === "draft" && ["rejected", "returned"].includes(po.approval.outcome)));
  const amendments = po.amendments ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={po.number}
        title={poTitle(po, m.material, supplier)}
        back={back}
        actions={
          <>
            {stepAllowed && step ? (
              <Button variant={showCard ? "outline" : "primary"} onClick={runStep}>
                {step.label(supplierName)}
              </Button>
            ) : null}
            {canConfirmDone ? (
              <Button variant={showCard ? "outline" : "primary"} onClick={() => setDoneOpen(true)}>
                Confirm done
              </Button>
            ) : null}
            {(po.status === "shipped" || (jobWork && po.status === "in-production")) && receiveAllowed ? (
              <Button variant={showCard ? "outline" : "primary"} asChild>
                <Link href={receiveHref}>Record a delivery</Link>
              </Button>
            ) : null}
            <Button variant="outline" asChild>
              <Link href={printHref(po.id)}>Print</Link>
            </Button>
            {raiser && late ? (
              <Button variant="outline" onClick={() => setLateOpen(true)}>
                Record late reason
              </Button>
            ) : null}
            {raiser && isCommitted(po) && po.status !== "closed" ? (
              <Button variant="outline" onClick={() => setSending(true)}>
                Send to supplier
              </Button>
            ) : null}
            {raiser && isEditable(po) ? (
              <Button variant="outline" asChild>
                <Link href={editHref("purchase-orders", po.id)}>Change this order</Link>
              </Button>
            ) : null}
            {canCloseRemainder ? (
              <Button variant="destructive" onClick={() => setCancelling(true)}>
                Cancel the remainder
              </Button>
            ) : canCancel ? (
              <Button variant="destructive" onClick={() => setCancelling(true)}>
                Cancel the order
              </Button>
            ) : null}
            {raiser || canRecordInvoice || (receiveAllowed && !["shipped", "partly-received"].includes(po.status) && !(jobWork && po.status === "in-production")) ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost">More</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {receiveAllowed && !["shipped", "partly-received"].includes(po.status) && !(jobWork && po.status === "in-production") ? (
                    <DropdownMenuItem asChild>
                      <Link href={receiveHref}>Record a delivery</Link>
                    </DropdownMenuItem>
                  ) : null}
                  {po.status === "confirmed" && canTransition(po, "shipped", user) ? (
                    <DropdownMenuItem onSelect={() => void moveTo("shipped", "Marked as shipped.")}>Mark shipped</DropdownMenuItem>
                  ) : null}
                  {canRecordInvoice ? (
                    <DropdownMenuItem asChild>
                      <Link href={`/buying/invoices/new?po=${po.id}`}>Record an invoice</Link>
                    </DropdownMenuItem>
                  ) : null}
                  {raiser ? <DropdownMenuItem onSelect={() => void duplicate()}>Duplicate</DropdownMenuItem> : null}
                  {raiser && po.status === "draft" ? (
                    <DropdownMenuItem onSelect={() => setConfirm("delete")}>Delete draft</DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <PoStatusPill status={po.status} kind={po.kind} />
          {jobWork ? <StatusPill tone="neutral">Work order</StatusPill> : null}
          {late ? <StatusPill tone="red">Late</StatusPill> : null}
        </div>
        {po.status === "cancelled" ? (
          <p className="text-sm text-muted-foreground">This order was cancelled, so it has no lifecycle left to follow.</p>
        ) : (
          <Stepper steps={lifecycle.map((s) => poStatusLabel({ status: s, kind: po.kind }))} current={stepIndex} attention={showCard || po.status === "pending-approval"} />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {card ? (
            <Card className="gap-3 px-6 shadow-raised">
              <div className="flex items-start justify-between gap-4">
                <h2 className="font-display text-2xl font-bold tracking-tight">{card.title}</h2>
                {card.deadline ? (
                  <span className="flex shrink-0 items-center gap-1 pt-1.5 text-[13px] font-semibold text-warning">
                    <Clock aria-hidden className="size-3.5" /> {card.deadline}
                  </span>
                ) : null}
              </div>
              <p className="max-w-prose text-[14.5px]">{card.body}</p>
              {card.facts}
              <div className="flex flex-wrap items-center gap-2">{card.actions}</div>
            </Card>
          ) : null}

          {amendments.length > 0 ? (
            <Card className="gap-2 px-5 py-4" aria-label="Amendments">
              <h3 className="text-[13px] text-muted-foreground">Amendments · revision {po.revision ?? 0}</h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13.5px]">
                {amendments.map((a, i) => (
                  <li key={i}>
                    <span className="font-semibold">Revision {a.version}</span> · {a.field} {a.from} → {a.to}{a.reason ? ` · ${CHANGE_REASON_LABELS[a.reason]}${a.note ? ` (${a.note})` : ""}` : ""} · {a.by} · {formatDateTime(a.at)}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {po.cancellation ? (
            <Card className="gap-1 px-5 py-4" aria-label="Cancellation">
              <h3 className="text-[13px] text-muted-foreground">Cancelled</h3>
              <p className="text-[13.5px]">
                <span className="font-semibold">{CANCEL_REASON_LABELS[po.cancellation.reason]}</span>
                {po.cancellation.note ? ` · ${po.cancellation.note}` : ""} · {po.cancellation.by} · {formatDateTime(po.cancellation.at)}
              </p>
            </Card>
          ) : null}

          {po.late || penaltyNote || (penaltyAmount > 0 && canRaiseReturn(user)) ? (
            <Card className="gap-2 px-5 py-4" aria-label="Late delivery">
              <h3 className="text-[13px] text-muted-foreground">Late delivery</h3>
              {po.late ? (
                <p className="text-[13.5px]">
                  <span className="font-semibold">Late: {LATE_REASON_LABELS[po.late.reason]}</span>
                  {po.late.note ? ` (${po.late.note})` : ""} · {po.late.by} · {formatDateTime(po.late.at)}
                </p>
              ) : null}
              {penaltyNote ? (
                <p className="text-[13.5px]">
                  Penalty raised on{" "}
                  <Link href={recordHref("returns", penaltyNote.id)} className="font-mono text-primary-text underline">
                    {penaltyNote.number}
                  </Link>
                </p>
              ) : penaltyAmount > 0 && canRaiseReturn(user) ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-[13.5px]">The contract allows a penalty of {formatMoney(penaltyAmount, po.currency)} for the late delivery.</p>
                  <Button variant="outline" onClick={() => void raisePenalty()}>
                    Raise penalty debit note
                  </Button>
                </div>
              ) : null}
            </Card>
          ) : null}

          {jobWork ? <WorkOrderComponents po={po} m={m} onIssue={canIssueMaterials(po, user) ? () => setIssuing(true) : undefined} /> : null}

          <DataTable
            data={po.lines}
            columns={lineColumns}
            caption="Quantities are in the unit each line was ordered in."
          />

          <div className="grid gap-4 md:grid-cols-3">
            <Card className="gap-1 px-5 py-4">
              <h3 className="text-[13px] text-muted-foreground">Delivery</h3>
              <p className="font-display text-base font-semibold">
                {received > 0 ? `${formatQty(received, uom)} at ${where}` : "Nothing has arrived yet"}
              </p>
              <p className="text-xs text-muted-foreground">
                {lastReceipt
                  ? `${formatDate(lastReceipt.receivedOn)} · recorded by ${lastReceipt.receivedBy}`
                  : `Due ${formatDate(dueFirst)} at ${where}`}
              </p>
            </Card>
            <Card className="gap-1 px-5 py-4">
              <h3 className="text-[13px] text-muted-foreground">Inspection</h3>
              {lastReceipt && worstQc ? (
                <>
                  <p className="flex items-center gap-2 font-display text-base font-semibold">
                    <Link href={recordHref("receipts", lastReceipt.id)} className="font-mono text-primary-text underline">
                      {lastReceipt.number}
                    </Link>
                    <StatusPill tone={QC_TONE[worstQc]}>{QC_LABEL[worstQc]}</StatusPill>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatQty(received, uom)} checked at {where}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to inspect until a delivery is recorded.</p>
              )}
            </Card>
            <Card className="gap-1 px-5 py-4">
              <h3 className="text-[13px] text-muted-foreground">Invoice</h3>
              {invoiceRows && invoiceRows.items.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {[...invoiceRows.items]
                    .sort((x, y) => y.number.localeCompare(x.number))
                    .map((inv) => (
                      <li key={inv.id} className="flex items-center gap-2 font-display text-base font-semibold">
                        <Link href={recordHref("invoices", inv.id)} className="font-mono text-primary-text underline">
                          {inv.supplierRef}
                        </Link>
                        <InvoiceStatusPill status={inv.status} />
                        <span data-numeric className="ml-auto font-mono text-[13px] font-normal">
                          {formatMoney(invoiceSubtotal(inv), po.currency)}
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 font-display text-base font-semibold">
                  {invoiced > 0 ? formatQty(invoiced, uom) : "Not invoiced yet"}
                  {invoiced > 0 && invoiced !== received ? <StatusPill tone="amber">{INVOICE_LABELS.difference}</StatusPill> : null}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {invoiced > 0 ? `Received ${formatQty(received, uom)} · payment on ${po.paymentTerms || "agreed terms"}` : `Payment on ${po.paymentTerms || "agreed terms"}`}
              </p>
            </Card>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <AdvancePanel po={po} />
          {poBudget && (po.status === "draft" || po.status === "pending-approval") ? <BudgetMeter label={budgetLabel(poBudget)} use={budgetUse(poBudget, allPoRows?.items ?? [], po)} /> : null}
          {showApproval && po.approval ? <ApprovalPanel state={po.approval} document={approvalDocument(po)} user={acting} onAct={act} /> : null}
          <DetailPanel
            items={[
              {
                label: "Supplier",
                value: supplier ? (
                  <Link href={recordHref("suppliers", supplier.id)} className="font-semibold text-primary-text underline">
                    {supplier.name}
                  </Link>
                ) : (
                  "—"
                ),
              },
              { label: "Bought by", value: m.company(po.companyId)?.name ?? "—" },
              { label: "Delivered to", value: m.location(po.deliverToId)?.name ?? "—" },
              { label: "Value", value: <Money amount={totals.subtotal} currency={po.currency} fxRate={po.fxRate} /> },
              { label: "Tax and charges", value: <Money amount={totals.tax + totals.charges} currency={po.currency} fxRate={po.fxRate} /> },
              { label: "Total", value: <Money amount={totals.total} currency={po.currency} fxRate={po.fxRate} /> },
              ...(poBudget
                ? [{ label: "Budget", value: <Link href={recordHref("budgets", poBudget.id)} className="font-semibold text-primary-text underline">{budgetLabel(poBudget)}</Link> }]
                : []),
              { label: "For", value: po.purpose || "—" },
              ...(po.notes.trim() ? [{ label: "Notes", value: <span className="whitespace-pre-line">{po.notes}</span> }] : []),
              { label: "Owner", value: userName(po.ownerId) },
            ]}
          />
          {incoming.length > 0 || canPlanShipment ? (
            <Card className="gap-2 px-5 py-4" aria-label="Incoming shipments">
              <h3 className="text-[13px] text-muted-foreground">Incoming shipments</h3>
              {incoming.map((s) => (
                <Link key={s.id} href={recordHref("incoming-shipments", s.id)} className="font-mono text-primary-text underline">
                  {s.number}
                </Link>
              ))}
              {canPlanShipment ? (
                <Button variant="outline" asChild>
                  <Link href={`/buying/shipments/new?po=${po.id}`}>Plan a shipment</Link>
                </Button>
              ) : null}
            </Card>
          ) : null}
          <SentLog refType="po" refId={po.id} />
          <Attachments items={po.attachments} canEdit={raiser} by={user.name} onChange={(attachments) => update.mutateAsync({ id: po.id, patch: { attachments } }).then(() => undefined)} />
          <HistoryTimeline entries={po.history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
        </div>
      </div>

      {sending ? (
        <SendDialog
          supplierName={supplierName}
          contacts={(supplier?.contacts ?? []).filter((c) => c.email || c.phone)}
          doc={{
            refType: "po",
            refId: po.id,
            subject: `${isJobWork(po) ? "Work order" : "Purchase order"} ${po.number}`,
            text: `Please find ${isJobWork(po) ? "work order" : "purchase order"} ${po.number} from ENZI.`,
            path: printHref(po.id),
          }}
          onClose={() => setSending(false)}
        />
      ) : null}

      {lateOpen ? <LateReasonDialog onConfirm={(i) => void recordLate(i)} onClose={() => setLateOpen(false)} /> : null}

      {doneOpen ? <ConfirmDoneDialog po={po} m={m} onConfirm={markDone} onClose={() => setDoneOpen(false)} /> : null}

      {issuing ? <IssueMaterialsDialog po={po} m={m} factoryLocationId={m.supplier(po.supplierId)?.locationId} onConfirm={issue} onClose={() => setIssuing(false)} /> : null}

      {cancelling ? (
        <CancelOrderDialog
          rest={po.status === "partly-received"}
          description={
            po.status === "partly-received"
              ? `What has arrived stays received. The pending quantity on each line is cancelled, and the order closes.`
              : `${supplierName} will be told the order is off. This cannot be undone.`
          }
          onConfirm={cancel}
          onClose={() => setCancelling(false)}
        />
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={dialog.title}
        description={dialog.description}
        confirmLabel={dialog.label}
        destructive={dialog.destructive}
        onConfirm={dialog.run}
      />
    </div>
  );
}

/** Asks why an order is late; the note is required for "Other". The domain refuses the rest. */
function LateReasonDialog({ onConfirm, onClose }: { onConfirm: (input: { reason: LateReason["reason"]; note?: string }) => void; onClose: () => void }) {
  const [reason, setReason] = useState<LateReason["reason"] | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!reason) return setError("Pick the reason first.");
    if (reason === "other" && !note.trim()) return setError("Say what the reason is when you choose Other.");
    onConfirm({ reason, note: note.trim() || undefined });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Record late reason</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Why is this order late? The sourcing lead sees it on the late-order item.</DialogDescription>
        <Field label="Reason" htmlFor="late-reason" error={reason ? null : error}>
          <Select value={reason} onValueChange={(v) => { setReason(v as LateReason["reason"]); setError(null); }}>
            <SelectTrigger id="late-reason" aria-label="Reason">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {LATE_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {LATE_REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={reason === "other" ? "Note (required)" : "Note"} htmlFor="late-note" error={reason ? error : null}>
          <Textarea id="late-note" value={note} onChange={(e) => { setNote(e.target.value); setError(null); }} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          <Button onClick={submit}>Save reason</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
