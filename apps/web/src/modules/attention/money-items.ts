import type { Supplier } from "@enzi/domain";
import { formatMinor, fromMinor } from "@enzi/domain/finance/money";
import { payableWord, paymentsDue, type PayableInvoice } from "@enzi/domain/finance/payables";
import type { PaymentRun } from "@enzi/domain/finance/payment-run";
import type { OpenInvoice } from "@enzi/domain/finance/receivables";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import type { BusinessCustomer } from "@enzi/domain/sales/business";
import { recordHref } from "@/src/shell/links";
import { daysBetween } from "@/src/modules/selling/reports/aggregate";
import type { PostingException } from "@/src/modules/money/posting";
import { addDays, firstWithRole, make, type Attention, type AttentionData, type Person } from "./engine";
import { policy } from "@enzi/domain/policy";

export interface MoneyData {
  paymentRuns?: PaymentRun[];
  /** Supplier invoices and jobber bills as payables see them. */
  payables?: PayableInvoice[];
  /** What cannot post yet: `pendingPostings(...).exceptions`. */
  postingExceptions?: PostingException[];
  suppliers?: Pick<Supplier, "id" | "name" | "bank">[];
  /** Business invoices with what is open: `openInvoices(...)`. */
  receivables?: OpenInvoice[];
  businesses?: Pick<BusinessCustomer, "id" | "name">[];
  /** Gateway settlement files; every unmatched row is for finance. */
  settlements?: { id: string; rows: { ref: string; status: "matched" | "unmatched"; reason?: string }[] }[];
}

const active = (users: Person[], role: Person["role"]) => users.filter((u) => u.role === role && u.status !== "inactive");
/** The first active finance user, else the first active founder. */
const financeOwner = (users: Person[]) => firstWithRole(users, "finance") || firstWithRole(users, "founder");

/** A run waiting for approval: a founder who did not make it (a finance user when no such founder), never its maker. */
function paymentApprovalItems(d: AttentionData & MoneyData, today: string): Attention[] {
  return (d.paymentRuns ?? [])
    .filter((r) => r.status === "draft")
    .map((r) => {
      const owner = [...active(d.users, "founder"), ...active(d.users, "finance")].find((u) => u.id !== r.madeBy.id);
      const href = recordHref("payment-runs", r.id);
      const total = r.items.reduce((n, i) => n + i.amountMinor, 0);
      return make(
        {
          id: `payment-approval-${r.id}`,
          kind: "payment-approval",
          title: `Approve payment run ${r.number}: ${formatMinor(total, r.currency)}`,
          detail: `${r.items.length} ${r.items.length === 1 ? "supplier" : "suppliers"} · made by ${r.madeBy.name}`,
          recordHref: href,
          ownerId: owner?.id ?? "",
          dueAt: r.payDate,
          severity: "info",
          pill: "Payment to approve",
          recordId: r.id,
          ref: r.number,
          body: `${r.madeBy.name} made this run. Someone else has to approve it before the bank list is made.`,
          actions: [{ label: "Review the run", variant: "primary", href }],
        },
        today,
      );
    });
}

/** An approved invoice or jobber bill no run holds, past its due date: finance pays it; critical after the policy's days. */
function paymentOverdueItems(d: AttentionData & MoneyData, today: string): Attention[] {
  return paymentsDue(d.payables ?? [], d.paymentRuns ?? [], today)
    .filter((i) => i.dueDate < today)
    .map((i) => {
      const days = Math.round((new Date(`${today}T00:00:00`).getTime() - new Date(`${i.dueDate}T00:00:00`).getTime()) / 86_400_000);
      const word = payableWord(i);
      // A jobber bill has no page of its own.
      const href = word === "Jobber bill" ? "/buying/jobber-bills" : recordHref("invoices", i.id);
      const supplier = d.supplierName(i.supplierId);
      return make(
        {
          id: `payment-overdue-${i.id}`,
          kind: "payment-overdue",
          title: `${supplier} ${word.toLowerCase()} ${i.number} is ${days} ${days === 1 ? "day" : "days"} overdue`,
          detail: `${i.number} · ${formatMinor(i.totalMinor, i.currency)}`,
          recordHref: href,
          ownerId: financeOwner(d.users),
          dueAt: i.dueDate,
          severity: days > policy("money.overdueCriticalDays") ? "critical" : "warning",
          pill: "Payment overdue",
          recordId: i.id,
          ref: i.number,
          body: `It was due on ${i.dueDate} and is not in a payment run. Put it in a run to pay ${supplier}.`,
          actions: [{ label: word === "Jobber bill" ? "Open jobber bills" : "Open the invoice", variant: "primary", href }],
        },
        today,
      );
    });
}

/** A business invoice with money still open, due before today: finance records the receipt; critical after the policy's days. */
function receivableOverdueItems(d: AttentionData & MoneyData, today: string): Attention[] {
  return (d.receivables ?? [])
    .filter((i) => i.openMinor > 0 && i.dueOn < today)
    .map((i) => {
      const days = daysBetween(i.dueOn, today);
      const href = recordHref("tax-invoices", i.id);
      const customer = d.businesses?.find((b) => b.id === i.customerId)?.name ?? "A business customer";
      return make(
        {
          id: `receivable-overdue-${i.id}`,
          kind: "receivable-overdue",
          title: `${customer} owes ${advanceMoney(fromMinor(i.openMinor, "INR"), "INR")}, ${days} ${days === 1 ? "day" : "days"} late`,
          detail: `${i.number} · due ${i.dueOn}`,
          recordHref: href,
          ownerId: financeOwner(d.users),
          dueAt: i.dueOn,
          severity: days > policy("money.overdueCriticalDays") ? "critical" : "warning",
          pill: "Customer is late",
          recordId: i.id,
          ref: i.number,
          body: `Invoice ${i.number} was due on ${i.dueOn}. Record the money when it arrives.`,
          actions: [{ label: "Record a receipt", variant: "primary", href: `/money/receivables/new?customer=${i.customerId}` }],
        },
        today,
      );
    });
}

/** One item per event that cannot post, with the reason; finance fixes the source. */
function postingExceptionItems(d: AttentionData & MoneyData, today: string): Attention[] {
  return (d.postingExceptions ?? []).map((e) => {
    const href = e.href ?? "/money";
    return make(
      {
        id: `posting-exception-${e.sourceType}-${e.sourceId}`,
        kind: "posting-exception",
        title: `${e.label} cannot post: ${e.reason}`,
        detail: e.sourceType,
        recordHref: href,
        ownerId: financeOwner(d.users),
        dueAt: today,
        severity: "warning",
        pill: "Posting to fix",
        recordId: e.sourceId,
        ref: e.label,
        body: `The books are missing this event until it is fixed: ${e.reason}`,
        actions: [{ label: "Open the source", variant: "primary", href }],
      },
      today,
    );
  });
}

/** A supplier bank change nobody has verified: active finance users other than the changer, else a founder other than the changer, else nobody. */
function bankUnverifiedItems(d: AttentionData & MoneyData, today: string): Attention[] {
  return (d.suppliers ?? []).flatMap((s) => {
    const bank = s.bank;
    if (!bank || bank.verifiedBy || !bank.changedBy) return [];
    const notChanger = (role: Person["role"]) => active(d.users, role).filter((u) => u.id !== bank.changedBy).map((u) => u.id);
    const finance = notChanger("finance");
    const founders = notChanger("founder");
    const owners = finance.length > 0 ? finance : founders.length > 0 ? founders.slice(0, 1) : [""];
    const href = recordHref("suppliers", s.id);
    return owners.map((ownerId) =>
      make(
        {
          id: `bank-unverified-${s.id}-${ownerId}`,
          kind: "bank-unverified",
          title: `Verify the bank details of ${s.name}`,
          detail: `Changed${bank.changedAt ? ` on ${bank.changedAt}` : ""} · not verified`,
          recordHref: href,
          ownerId,
          dueAt: bank.changedAt ? addDays(bank.changedAt, 2) : today,
          severity: "warning",
          pill: "Bank to verify",
          recordId: s.id,
          ref: s.name,
          body: `${s.name} cannot be paid until someone other than the person who changed the bank account confirms it.`,
          actions: [{ label: "Open the supplier", variant: "primary", href }],
        },
        today,
      ),
    );
  });
}

/** One item per unmatched settlement row, until the same ref is matched in a different settlement file (a match in the same file hides nothing: a repeat there may be a double payout). */
function settlementItems(d: AttentionData & MoneyData, today: string): Attention[] {
  const all = d.settlements ?? [];
  const matchedIn = (ref: string, fileId: string) => all.some((o) => o.id !== fileId && o.rows.some((r) => r.status === "matched" && r.ref === ref));
  return all.flatMap((s) =>
    s.rows
      .map((r, index) => ({ r, index }))
      .filter(({ r }) => r.status === "unmatched" && !matchedIn(r.ref, s.id))
      .map(({ r, index }) =>
        make(
          {
            id: `settlement-unmatched-${s.id}-${index}-${r.ref}`,
            kind: "settlement-unmatched",
            title: `Settlement ${s.id} row ${r.ref} did not match`,
            detail: r.reason ?? "Unmatched",
            recordHref: "/money/store-money",
            ownerId: financeOwner(d.users),
            dueAt: today,
            severity: "warning",
            pill: "Settlement to match",
            recordId: `${s.id}-${index}-${r.ref}`,
            ref: r.ref,
            body: `The gateway paid this row but no order or till session matches it${r.reason ? `: ${r.reason}` : "."}`,
            actions: [{ label: "Open Store money", variant: "primary", href: "/money/store-money" }],
          },
          today,
        ),
      ),
  );
}

export const moneyItems = (d: AttentionData & MoneyData, today: string): Attention[] => [
  ...paymentApprovalItems(d, today),
  ...paymentOverdueItems(d, today),
  ...receivableOverdueItems(d, today),
  ...postingExceptionItems(d, today),
  ...bankUnverifiedItems(d, today),
  ...settlementItems(d, today),
];
