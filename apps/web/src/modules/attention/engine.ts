import type { AttentionItem } from "@enzi/domain/activity";
import { localToday } from "@enzi/domain/dates";
import type { UserRole } from "@enzi/domain";
import {
  attentionKind,
  canRaise,
  isLate,
  LATE_REASON_LABELS,
  canReceive,
  canTransition,
  lineRemaining,
  netRate,
  poTotals,
  type PurchaseOrder,
} from "@enzi/domain/procurement/purchase-order";
import { availableQty, canRaiseReturn, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { matchInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { can, ROLES } from "@enzi/domain/access";
import type { StockLevel } from "@enzi/domain/stock/levels";
import type { Movement } from "@enzi/domain/stock/ledger";
import { stockOuts } from "@/src/modules/stock/reports/aggregate";
import { atOwnPlace, totalMissing, type Transfer } from "@enzi/domain/stock/transfer";
import type { Claim } from "@enzi/domain/finance/claim";
import { claimTotals, type Receipt } from "@enzi/domain/procurement/receipt";
import { canDecide, currentLevel } from "@enzi/domain/procurement/approvals";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import { awaitingSlot, canActOnSlot, type Sample } from "@enzi/domain/procurement/sample";
import { supplierPerformance } from "@enzi/domain/procurement/supplier-performance";
import { differencePieces, type Count } from "@enzi/domain/stock/count";
import { formatDate, formatINR, formatMoney, formatQty } from "@enzi/ui";
import { recordHref, compareHref } from "@/src/shell/links";
import { sellingItems, type SellingData } from "./selling-items";
import { warehouseItems, type WarehouseData } from "./warehouse-items";
import { makingItems, type MakingData } from "./making-items";
import { moneyItems, type MoneyData } from "./money-items";
import { policy } from "@enzi/domain/policy";

/** The mutations the Today card can run in place; anything else is a link to the record. */
export type ActionId = "accept-short" | "approve-requisition" | "approve-sample";

export interface AttentionAction {
  label: string;
  variant: "primary" | "outline" | "ghost";
  href?: string;
  run?: ActionId;
  /** Sentence for the record's history when the action runs. */
  history?: string;
  /** Sentence for the toast, and for "Done today", when the action has run. */
  message?: string;
}

export interface Fact {
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}

/** An AttentionItem plus what Today needs to show it as a card and act on it. */
export interface Attention extends AttentionItem {
  /** Word on the pill: "Short on arrival". */
  pill: string;
  /** The record's number, shown mono: "PO-IN-000212". */
  ref: string;
  body: string;
  facts: Fact[];
  /** "Decide by 18:00 today", "Due Friday", "Overdue since 5 Dec". */
  deadline: string;
  /** One sentence of context with numbers, or empty. */
  hint: string;
  /** The record the item is about, to run an action on. */
  recordId: string;
  /** Only what the current user may do. */
  actions: AttentionAction[];
}

export interface Person {
  id: string;
  name: string;
  role: UserRole;
  /** The store or warehouse this person works from. */
  locationId?: string;
  /** Session users carry it; someone inactive never owns an item. */
  status?: "active" | "inactive";
}

export interface AttentionData extends SellingData, WarehouseData, MakingData, MoneyData {
  pos: PurchaseOrder[];
  rfqs: Rfq[];
  samples: Sample[];
  requisitions: Requisition[];
  /** From `useContractAttention()`. */
  contractItems: AttentionItem[];
  /** Extra items from elsewhere, added as they are. */
  invoiceItems?: Attention[];
  /** Debit notes, credit note requests and goods returns; they take claimed shortfalls off Today. */
  returns?: ReturnNote[];
  invoices?: SupplierInvoice[];
  /** Stock counts; a difference waits for the approver and a count about to fall due for its counter. */
  counts?: Count[];
  /** Name of a place, for the sentence on a count. */
  placeName?: (id: string) => string;
  /** Transfers; one that was received short is a decision for the receiving place. */
  transfers?: Transfer[];
  locationName?: (id: string) => string;
  /** Ledger history, the stores and the active SKUs; a store that ran out of something it held is flagged. */
  stock?: { movements: Movement[]; stores: { id: string; name: string }[]; activeSkuIds: string[]; levels?: Pick<StockLevel, "skuId" | "locationId" | "min">[] };
  /** Posted receipts; one that came in short or damaged is a claim for finance to raise with the carrier. */
  receipts?: Receipt[];
  /** Stored claims; any claim on a receipt, even one closed without money, ends its "claim from the carrier" item. */
  claims?: Claim[];
  users: Person[];
  supplierName: (id: string) => string;
  /** "Single jersey 180 gsm" */
  materialName: (id: string) => string;
}

const dateOf = (iso: string) => iso.slice(0, 10);

/** The local calendar date of a timestamp; a plain date stays as it is. */
export const localDate = (iso: string): string => (iso.length > 10 ? localToday(new Date(iso)) : iso);

export function addDays(date: string, days: number): string {
  const d = new Date(`${localDate(date)}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localToday(d);
}

const daysBetween = (from: string, to: string) =>
  Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000);

/** "Decide by 18:00 today", "Overdue since 5 Dec", "Due today", "Due Friday", "Due 24 Dec". */
export function deadlineText(dueAt: string, today: string): string {
  const date = dateOf(dueAt);
  if (dueAt.length > 10 && date === today) return `Decide by ${dueAt.slice(11, 16)} today`;
  if (date < today) return `Overdue since ${formatDate(date)}`;
  if (date === today) return "Due today";
  const ahead = daysBetween(today, date);
  if (ahead <= 6) return `Due ${new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}`;
  return `Due ${formatDate(date)}`;
}

const lastDate = (history: { at: string }[], fallback: string) =>
  history.reduce((latest, h) => (dateOf(h.at) > latest ? dateOf(h.at) : latest), "") || fallback;

export const firstWithRole = (users: Person[], role: Person["role"]) => users.find((u) => u.role === role && u.status !== "inactive")?.id ?? "";

/** The record's owner when they are a known user, otherwise the first user in the fallback role. */
export const resolveOwner = (id: string, role: Person["role"], users: Person[]): string =>
  users.some((u) => u.id === id) ? id : firstWithRole(users, role);

export function make(base: Omit<Attention, "deadline" | "hint" | "facts" | "actions"> & Partial<Pick<Attention, "hint" | "facts" | "actions">>, today: string): Attention {
  return { hint: "", facts: [], actions: [], deadline: deadlineText(base.dueAt, today), ...base };
}

function poItems(d: AttentionData, user: Person, today: string): Attention[] {
  const out: Attention[] = [];
  for (const po of d.pos) {
    let kind = attentionKind(po, today);
    // What is still unclaimed after debit notes and credit note requests on this order.
    const poReturns = (d.returns ?? []).filter((r) => r.poId === po.id);
    const left = (l: PurchaseOrder["lines"][number]) => availableQty("credit-note-request", l, undefined, poReturns);
    const shortLines = po.lines.filter((l) => l.receivedQty > 0 && lineRemaining(l) > 0 && left(l) > 0);
    // A fully claimed shortfall is no longer a decision, and its own line is not late either (the claim is being chased);
    // another line of the order can still be late.
    const claimedLate = kind === "short" && shortLines.length === 0;
    const lateLines = po.lines.filter((l) => l.dueDate < today && lineRemaining(l) > 0 && !(claimedLate && l.receivedQty > 0));
    if (claimedLate) kind = isLate(po, today) && lateLines.length > 0 ? "late" : null;
    if (!kind) continue;
    const supplier = d.supplierName(po.supplierId);
    const href = recordHref("purchase-orders", po.id);
    const open: AttentionAction = { label: "Open the order", variant: "outline", href };
    const receive: AttentionAction = { label: "Record a delivery", variant: "ghost", href: `/buying/receipts/new?po=${po.id}` };
    const mayReceive = canReceive(po) && can(user, "receipt.post");

    if (kind === "short") {
      const one = shortLines.length === 1 ? shortLines[0] : undefined;
      const claimedOne = one ? lineRemaining(one) - left(one) : 0;
      const value = shortLines.reduce((s, l) => s + left(l) * netRate(l), 0);
      const tax = shortLines.reduce((s, l) => s + (left(l) * netRate(l) * l.taxPct) / 100, 0);
      const money = formatMoney(Math.round(value + tax), po.currency);
      const history = d.pos.filter((p) => p.supplierId === po.supplierId && ["partly-received", "received", "closed"].includes(p.status));
      const perf = supplierPerformance(history.flatMap((p) => p.lines.map((l) => ({ dueDate: l.dueDate, receivedAt: null, orderedQty: l.qty, receivedQty: l.receivedQty, valueInr: 0 }))));
      out.push(
        make(
          {
            id: `po-${po.id}-short`,
            kind: "short-delivery",
            title: one ? `The ${d.materialName(one.materialId)} from ${supplier} arrived ${formatQty(left(one), one.uom)} short` : `${supplier} delivered ${shortLines.length} lines short`,
            detail: `${po.number} · ${po.purpose}`,
            recordHref: href,
            ownerId: resolveOwner(po.ownerId, "sourcing", d.users),
            dueAt: `${today}T18:00:00`,
            severity: "warning",
            pill: "Short on arrival",
            recordId: po.id,
            ref: po.number,
            body: one
              ? `${formatQty(one.receivedQty, one.uom)} of ${formatQty(one.qty, one.uom)} has arrived. A credit note would be ${money} including tax.`
              : `Part of ${po.number} has arrived. A credit note for what is missing would be ${money} including tax.`,
            facts: one
              ? [
                  { label: "Ordered", value: formatQty(one.qty, one.uom) },
                  { label: "Received", value: formatQty(one.receivedQty, one.uom) },
                  {
                    label: "Short by",
                    value: formatQty(left(one), one.uom),
                    sub: claimedOne > 0 ? `${formatQty(claimedOne, one.uom)} already claimed` : formatMoney(Math.round(value), po.currency),
                    highlight: true,
                  },
                ]
              : [],
            hint: history.length >= 2 && perf.shortPct !== null ? `${supplier} has delivered ${perf.shortPct}% short across ${history.length} orders.` : "",
            actions: [
              ...(canRaiseReturn(user) ? [{ label: `Ask ${supplier} for a credit note`, variant: "primary" as const, href: `/buying/returns/new?po=${po.id}&kind=short` }] : []),
              ...(canTransition(po, "closed", user) ? [{
                    label: "Accept the short delivery",
                    variant: "outline" as const,
                    run: "accept-short" as const,
                    history: "Accepted the short delivery",
                    message: `Short delivery from ${supplier} accepted. ${po.number} is closed.`,
                  }] : []),
              ...(mayReceive ? [receive] : []),
              ...(canRaise(user) ? [] : [open]),
            ],
          },
          today,
        ),
      );
    } else if (kind === "over") {
      const over = po.lines.find((l) => l.receivedQty > l.qty)!;
      out.push(
        make(
          {
            id: `po-${po.id}-over`,
            kind: "short-delivery",
            title: `${supplier} delivered more ${d.materialName(over.materialId)} than ordered`,
            detail: `${po.number} · ${po.purpose}`,
            recordHref: href,
            ownerId: resolveOwner(po.ownerId, "sourcing", d.users),
            dueAt: `${today}T18:00:00`,
            severity: "warning",
            pill: "Delivered over",
            recordId: po.id,
            ref: po.number,
            body: `${formatQty(over.receivedQty, over.uom)} arrived against ${formatQty(over.qty, over.uom)} ordered.`,
            facts: [
              { label: "Ordered", value: formatQty(over.qty, over.uom) },
              { label: "Received", value: formatQty(over.receivedQty, over.uom) },
              { label: "Over by", value: formatQty(over.receivedQty - over.qty, over.uom), highlight: true },
            ],
            actions: [{ ...open, variant: "primary" }],
          },
          today,
        ),
      );
    } else {
      const overdue = lateLines;
      const first = overdue.reduce((a, b) => (a.dueDate <= b.dueDate ? a : b));
      const days = daysBetween(first.dueDate, today);
      out.push(
        make(
          {
            id: `po-${po.id}-late`,
            kind: "late-po",
            title: `${po.number} from ${supplier} is ${days} ${days === 1 ? "day" : "days"} late`,
            detail: [po.purpose, po.late ? `Late: ${LATE_REASON_LABELS[po.late.reason]}${po.late.note ? ` (${po.late.note})` : ""}` : "No reason recorded"].filter(Boolean).join(" · "),
            recordHref: href,
            ownerId: resolveOwner(po.ownerId, "sourcing", d.users),
            dueAt: first.dueDate,
            severity: days >= 7 ? "critical" : "warning",
            pill: "Late",
            recordId: po.id,
            ref: po.number,
            body: `${d.materialName(first.materialId)} was due ${formatDate(first.dueDate)} and ${formatQty(first.receivedQty, first.uom)} of ${formatQty(first.qty, first.uom)} has arrived.`,
            facts: [
              { label: "Due", value: formatDate(first.dueDate) },
              { label: "Received", value: formatQty(first.receivedQty, first.uom) },
              { label: "Still to come", value: formatQty(lineRemaining(first), first.uom), highlight: true },
            ],
            actions: mayReceive ? [{ ...receive, variant: "primary" }, open] : [{ ...open, variant: "primary" }],
          },
          today,
        ),
      );
    }
  }
  return out;
}

/** An order whose current approval level has not decided yet. It is the level's person's to act on. */
function approvalItems(d: AttentionData, user: Person, today: string): Attention[] {
  return d.pos.flatMap((po) => {
    const a = po.status === "pending-approval" ? po.approval : undefined;
    const i = a ? currentLevel(a) : -1;
    if (!a || i < 0) return [];
    const role = a.levels[i].role;
    const mine = canDecide(a, "po", user);
    const value = formatINR(poTotals(po).totalInr);
    const label = ROLES.find((r) => r.id === role)?.label ?? role;
    const href = recordHref("purchase-orders", po.id);
    return [
      make(
        {
          id: `approval-${po.id}-${i}`,
          kind: "approval-waiting",
          title: mine ? `Waiting for your approval: ${po.number} ${value}` : `Waiting for ${label.toLowerCase()} approval: ${po.number} ${value}`,
          detail: `${d.supplierName(po.supplierId)} · level ${i + 1} of ${a.levels.length}`,
          recordHref: href,
          ownerId: firstWithRole(d.users, role),
          dueAt: addDays(a.submittedAt, 2),
          severity: "info",
          pill: "Needs approval",
          recordId: po.id,
          ref: po.number,
          body: `${po.purpose || po.number} is ${value} and cannot go to ${d.supplierName(po.supplierId)} until it is approved.`,
          actions: [{ label: mine ? "Review and approve" : "Open the order", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

function quoteItems(d: AttentionData, user: Person, today: string): Attention[] {
  return d.rfqs
    .filter((r) => r.status === "quotes-in")
    .map((r) =>
      make(
        {
          id: `rfq-${r.id}`,
          kind: "quotes-to-award",
          title: `Choose a supplier for ${r.title}`,
          detail: `${r.number} · ${r.quotes.length} of ${r.supplierIds.length} quotes in`,
          recordHref: compareHref(r.id),
          ownerId: firstWithRole(d.users, "sourcing"),
          dueAt: r.dueDate,
          severity: r.dueDate < today ? "warning" : "info",
          pill: "Quotes in",
          recordId: r.id,
          ref: r.number,
          body: `${r.quotes.length} of ${r.supplierIds.length} suppliers have answered. Put the quotes side by side and award the order.`,
          actions: can(user, "quote.award") ? [{ label: "Compare the quotes", variant: "primary", href: compareHref(r.id) }] : [{ label: "Open the request", variant: "outline", href: recordHref("quotes", r.id) }],
        },
        today,
      ),
    );
}

function sampleItems(d: AttentionData, user: Person, today: string): Attention[] {
  return d.samples.flatMap((s) => {
    const slot = awaitingSlot(s);
    if (!slot) return [];
    const mine = canActOnSlot(user, slot);
    const what = `${d.materialName(s.materialId)} sample from ${d.supplierName(s.supplierId)}`;
    return [
      make(
        {
          id: `sample-${s.id}-${slot}`,
          kind: "sample-awaiting",
          title: `Approve the ${what}`,
          detail: `${s.number} · round ${s.round} · waiting for the ${slot}`,
          recordHref: recordHref("samples", s.id),
          ownerId: firstWithRole(d.users, slot),
          dueAt: addDays(lastDate(s.history, today), 3),
          severity: "info",
          pill: slot === "designer" ? "Awaiting designer" : "Awaiting founder",
          recordId: s.id,
          ref: s.number,
          body: slot === "designer" ? "The sample has arrived and needs the designer's look first." : "The designer has approved it. The founder's approval is the last step before bulk.",
          actions: [
            ...(mine ? [{ label: `Approve as ${slot}`, variant: "primary" as const, run: "approve-sample" as const }] : []),
            { label: "Open the sample", variant: mine ? ("outline" as const) : ("primary" as const), href: recordHref("samples", s.id) },
          ],
        },
        today,
      ),
    ];
  });
}

function requisitionItems(d: AttentionData, user: Person, today: string): Attention[] {
  return d.requisitions
    .filter((r) => r.status === "submitted")
    .map((r) => {
      const who = d.users.find((u) => u.id === r.requestedBy)?.name ?? "Someone";
      return make(
        {
          id: `req-${r.id}`,
          kind: "requisition-awaiting",
          title: `Approve ${r.number}: ${r.reason}`,
          detail: `${who} · ${r.lines.length} ${r.lines.length === 1 ? "line" : "lines"}`,
          recordHref: recordHref("requisitions", r.id),
          ownerId: firstWithRole(d.users, "sourcing"),
          dueAt: addDays(lastDate(r.history, today), 2),
          severity: "info",
          pill: "Needs approval",
          recordId: r.id,
          ref: r.number,
          body: `${who} needs ${r.lines.length === 1 ? "one item" : `${r.lines.length} items`} by ${formatDate(r.neededBy)}.`,
          actions: [
            ...(can(user, "requisition.approve") ? [{ label: "Approve this requisition", variant: "primary" as const, run: "approve-requisition" as const }] : []),
            { label: "Open the requisition", variant: can(user, "requisition.approve") ? ("outline" as const) : ("primary" as const), href: recordHref("requisitions", r.id) },
          ],
        },
        today,
      );
    });
}

function invoiceDifferenceItems(d: AttentionData, user: Person, today: string): Attention[] {
  const invoices = d.invoices ?? [];
  return invoices
    .filter((i) => i.status === "difference")
    .map((inv) => {
      const po = d.pos.find((p) => p.id === inv.poId);
      const supplier = d.supplierName(inv.supplierId);
      const match = po ? matchInvoice(po, inv, invoices.filter((o) => o.poId === inv.poId && o.id !== inv.id)) : undefined;
      const over = match ? formatMoney(Math.abs(match.difference), po!.currency) : "";
      const dueAt = inv.dueDate || addDays(inv.invoiceDate, 3);
      return make(
        {
          id: `invoice-${inv.id}`,
          kind: "invoice-difference",
          title: `${supplier} invoice ${inv.supplierRef} does not match the order`,
          detail: `${inv.number} · ${po?.number ?? "order"}`,
          recordHref: recordHref("invoices", inv.id),
          ownerId: firstWithRole(d.users, "finance") || firstWithRole(d.users, "founder"),
          dueAt,
          severity: dueAt < today ? "critical" : "warning",
          pill: "Invoice difference",
          recordId: inv.id,
          ref: inv.number,
          body: match
            ? `${supplier} billed ${over} ${match.difference > 0 ? "more" : "less"} than the order and what arrived allow. Resolve it before the invoice is paid.`
            : `${supplier} billed something the order and receipts do not support. Resolve it before the invoice is paid.`,
          actions: [
            ...(canRaiseReturn(user) ? [{ label: "Ask for a credit note", variant: "primary" as const, href: `/buying/returns/new?po=${inv.poId}&kind=short&invoice=${encodeURIComponent(inv.supplierRef)}` }] : []),
            { label: "Open the invoice", variant: canRaiseReturn(user) ? ("outline" as const) : ("primary" as const), href: recordHref("invoices", inv.id) },
          ],
        },
        today,
      );
    });
}

/** A note raised more than a week ago that the supplier has not acknowledged; the raiser's to chase. */
function unacknowledgedReturnItems(d: AttentionData, today: string): Attention[] {
  return (d.returns ?? [])
    .filter((r) => r.status === "raised" && daysBetween(r.raisedOn, today) > 7)
    .map((r) => {
      const raiser = d.users.find((u) => u.name === r.history[0]?.by);
      return make(
        {
          id: `return-${r.id}`,
          kind: "return-unacknowledged",
          title: `${d.supplierName(r.supplierId)} has not acknowledged ${r.number} yet`,
          detail: `${r.number} · raised ${formatDate(r.raisedOn)}`,
          recordHref: recordHref("returns", r.id),
          ownerId: raiser?.id ?? firstWithRole(d.users, "sourcing"),
          dueAt: addDays(r.raisedOn, 7),
          severity: "info",
          pill: "Not acknowledged",
          recordId: r.id,
          ref: r.number,
          body: `It was raised on ${formatDate(r.raisedOn)}. Ask ${d.supplierName(r.supplierId)} to confirm they have it.`,
          actions: [{ label: "Open the note", variant: "primary", href: recordHref("returns", r.id) }],
        },
        today,
      );
    });
}

function contractItems(d: AttentionData, today: string): Attention[] {
  return d.contractItems.map((c) =>
    make(
      {
        ...c,
        ownerId: resolveOwner(c.ownerId, "sourcing", d.users),
        pill: "Contract",
        body: c.detail,
        recordId: c.id.replace(/^contract-/, ""),
        ref: "Contract",
        actions: [{ label: "Open the contract", variant: "primary", href: c.recordHref }],
      },
      today,
    ),
  );
}

/** Days ahead that a count not yet started turns up on its counter's Today. */
const COUNT_LEAD_DAYS = 2;

const countHref = (id: string) => `/stock/counts/view?id=${encodeURIComponent(id)}`;

/** A submitted count with a difference is the approver's; a planned count due within two days is the counter's. */
function countItems(d: AttentionData, user: Person, today: string): Attention[] {
  const where = (c: Count) => d.placeName?.(c.locationId) ?? "the place";
  return (d.counts ?? []).flatMap((c) => {
    const href = countHref(c.id);
    if ((c.status === "submitted" || c.status === "review") && c.submittedAt) {
      const pieces = differencePieces(c.lines);
      if (pieces === 0) return [];
      const mine = can(user, "stock.adjust");
      return [
        make(
          {
            id: `count-${c.id}-difference`,
            kind: "count-difference",
            title: `Stock difference at count ${c.number}: ${pieces} ${pieces === 1 ? "piece" : "pieces"}`,
            detail: `${where(c)} · ${c.lines.length} lines counted`,
            recordHref: href,
            ownerId: firstWithRole(d.users, "founder"),
            dueAt: addDays(c.submittedAt, policy("stock.countDecideDays")),
            severity: "warning",
            pill: "Count difference",
            recordId: c.id,
            ref: c.number,
            body: `The count at ${where(c)} does not match the ledger. Approve it to post the corrections or send lines back for a recount.`,
            actions: [{ label: mine ? "Review the count" : "Open the count", variant: "primary", href }],
          },
          today,
        ),
      ];
    }
    if (c.status === "planned" && c.dueDate <= addDays(today, COUNT_LEAD_DAYS)) {
      return [
        make(
          {
            id: `count-${c.id}-due`,
            kind: "count-due",
            title: `Count ${where(c)}`,
            detail: `${c.number} · due ${formatDate(c.dueDate)}`,
            recordHref: href,
            ownerId: resolveOwner(c.counterId, "warehouse", d.users),
            dueAt: c.dueDate,
            severity: c.dueDate < today ? "warning" : "info",
            pill: "Count due",
            recordId: c.id,
            ref: c.number,
            body: `Start the count to freeze what the ledger expects, then enter what is on the shelves.`,
            actions: [{ label: "Open the count", variant: "primary", href }],
          },
          today,
        ),
      ];
    }
    return [];
  });
}

/** A transfer received short: the receiving store's manager (or the warehouse) resolves it within two days. */
function transferItems(d: AttentionData, user: Person, today: string): Attention[] {
  return (d.transfers ?? [])
    .filter((t) => t.status === "received-short")
    .map((t) => {
      const missing = totalMissing(t);
      const place = d.locationName?.(t.toLocationId) ?? t.toLocationId;
      const href = recordHref("transfers", t.id);
      const mine = can(user, "transfer.resolve") && atOwnPlace(t, user);
      return make(
        {
          id: `transfer-${t.id}-short`,
          kind: "transfer-short",
          title: `Transfer ${t.number} received ${missing} short: resolve the difference`,
          detail: `${t.number} · ${place}`,
          recordHref: href,
          ownerId: d.users.find((u) => u.role === "store" && u.locationId === t.toLocationId)?.id ?? firstWithRole(d.users, "warehouse"),
          dueAt: addDays(t.receivedAt ?? t.requestedAt, 2),
          severity: "warning",
          pill: "Received short",
          recordId: t.id,
          ref: t.number,
          body: `${place} counted ${missing} ${missing === 1 ? "piece" : "pieces"} fewer than were sent. Say whether they were found, claimed from the courier or written off.`,
          actions: [{ label: mine ? "Resolve the difference" : "Open the transfer", variant: "primary", href }],
        },
        today,
      );
    });
}

/** One item per store: "N SKUs out at Bandra". Its manager owns it (the warehouse when the store has none); due tomorrow. */
function stockOutItems(d: AttentionData, today: string): Attention[] {
  if (!d.stock) return [];
  const out = stockOuts(d.stock.movements, d.stock.stores.map((s) => s.id), d.stock.activeSkuIds, d.stock.levels);
  return d.stock.stores.flatMap((store) => {
    const n = out.filter((o) => o.storeId === store.id).length;
    if (n === 0) return [];
    const href = "/stock/reports?report=stock-outs";
    return [
      make(
        {
          id: `stock-out-${store.id}`,
          kind: "stock-out",
          title: `${n} ${n === 1 ? "SKU" : "SKUs"} out at ${store.name}`,
          detail: `${store.name} · nothing ready to sell`,
          recordHref: href,
          ownerId: d.users.find((u) => u.role === "store" && u.locationId === store.id)?.id ?? (firstWithRole(d.users, "warehouse") || firstWithRole(d.users, "founder")),
          dueAt: addDays(today, 1),
          severity: "warning",
          pill: "Out of stock",
          recordId: store.id,
          ref: store.name,
          body: `${store.name} has nothing ready to sell of ${n} ${n === 1 ? "SKU" : "SKUs"} it held before. Ask for a transfer or reorder.`,
          actions: [{ label: "See the stock-outs", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

/** A posted receipt that is short or damaged and was never claimed for (no claim, no old claim status): finance claims within the policy's days. */
function receiptClaimItems(d: AttentionData, today: string): Attention[] {
  return (d.receipts ?? [])
    .filter((r) => r.status === "posted" && (r.claim ?? "none") === "none" && !d.claims?.some((c) => c.source.type === "receipt" && c.source.id === r.id))
    .flatMap((r) => {
      const { short, damaged } = claimTotals(r);
      if (short + damaged <= 0) return [];
      const href = recordHref("receipts", r.id);
      return [
        make(
          {
            id: `receipt-${r.id}-claim`,
            kind: "receipt-claim",
            title: `Receipt ${r.number} short ${short} / damaged ${damaged}: claim from the carrier`,
            detail: r.number,
            recordHref: href,
            ownerId: firstWithRole(d.users, "finance"),
            dueAt: addDays(r.receivedOn, policy("buying.claimWithinDays")),
            severity: "warning",
            pill: "Claim from carrier",
            recordId: r.id,
            ref: r.number,
            body: `${short} pieces fewer than the dispatch note and ${damaged} damaged. Claim them from the carrier and record the claim on the receipt.`,
            actions: [{ label: "Open the receipt", variant: "primary", href }],
          },
          today,
        ),
      ];
    });
}

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** Everything that needs someone, soonest deadline first, with actions that suit `user`. */
export function buildAttention(d: AttentionData, user: Person, today: string = localToday()): Attention[] {
  return [
    ...poItems(d, user, today),
    ...approvalItems(d, user, today),
    ...quoteItems(d, user, today),
    ...sampleItems(d, user, today),
    ...requisitionItems(d, user, today),
    ...contractItems(d, today),
    ...invoiceDifferenceItems(d, user, today),
    ...unacknowledgedReturnItems(d, today),
    ...countItems(d, user, today),
    ...transferItems(d, user, today),
    ...stockOutItems(d, today),
    ...receiptClaimItems(d, today),
    ...sellingItems(d, today),
    ...warehouseItems(d, today),
    ...makingItems(d, today),
    ...moneyItems(d, today),
    ...(d.invoiceItems ?? []),
  ].sort((a, b) => a.dueAt.localeCompare(b.dueAt) || SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.id.localeCompare(b.id));
}

/** The founder and the auditor see everyone's items (the actions on them stay off, because those ask `can()`). */
export const seesEveryonesItems = (user: Pick<Person, "role">): boolean => can(user, "attention.seeAll");

/** The items that are yours; the founder sees everyone's. */
export const itemsFor = (items: Attention[], user: Pick<Person, "id" | "role">): Attention[] =>
  seesEveryonesItems(user) ? items : items.filter((i) => i.ownerId === user.id);
