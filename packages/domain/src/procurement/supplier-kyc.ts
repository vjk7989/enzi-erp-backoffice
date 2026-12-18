import { can } from "../access";
import type { Supplier, UserRole } from "../masters";

export { UDYAM_FORMAT } from "../masters";

const isIndia = (s: Pick<Supplier, "country">) => s.country.trim().toLowerCase() === "india";

/** The KYC list, derived from what the supplier already has. Items that do not apply are left out. */
export function kycChecklist(s: Supplier): { label: string; done: boolean; gap: string }[] {
  const india = isIndia(s);
  const items = [
    { label: "GSTIN", india: true, done: !!s.gstin, gap: "Add their GSTIN." },
    { label: "PAN", india: true, done: !!s.pan, gap: "Add their PAN." },
    { label: "MSME status", india: true, done: !!s.msme, gap: "Choose their MSME status." },
    { label: "Bank details", india: false, done: !!s.bank, gap: "Add their bank details." },
    { label: "Bank verified by a second person", india: false, done: !!s.bank?.verifiedBy, gap: "Have a second person verify their bank details." },
    { label: "Contact", india: false, done: s.contacts.some((c) => !!c.email?.trim() || !!c.phone?.trim()), gap: "Add a contact with an email or a phone number." },
  ];
  return items.filter((i) => india || !i.india).map(({ label, done, gap }) => ({ label, done, gap }));
}

/** The gap sentences, in checklist order. */
export const kycGaps = (s: Supplier): string[] => kycChecklist(s).filter((i) => !i.done).map((i) => i.gap);

/** The first sentence that stops this person approving this supplier, or null. */
export function approveProblem(s: Supplier, user: { role: UserRole; status?: "active" | "inactive" } | null | undefined): string | null {
  if (!can(user, "supplier.approve")) return "Only the founder approves new suppliers.";
  if (s.onboarding !== "pending") return `${s.name} is already approved.`;
  const gaps = kycGaps(s);
  if (gaps.length) return `Finish the checklist first. ${gaps[0]}`;
  return null;
}

/** The sentence that stops a new order for a supplier still waiting for approval, or null. */
export const awaitingApproval = (s: Supplier): string | null =>
  s.onboarding === "pending" ? `${s.name} is waiting for approval. The founder approves new suppliers before their first order.` : null;

/** N from "Net N" in the payment terms, or null. */
export function termDays(terms: string): number | null {
  const m = /Net (\d+)/i.exec(terms);
  return m ? Number(m[1]) : null;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The latest day a micro or small Indian supplier may be paid: acceptance + 45 days, or + 15 when the terms name no "Net N". Others have no limit. */
export function msmePayBy(s: Supplier, terms: string, acceptedOn: string): { payBy: string; acceptedOn: string; limitDays: 45 | 15 } | null {
  if (!isIndia(s) || (s.msme !== "micro" && s.msme !== "small")) return null;
  const limitDays = termDays(terms) === null ? 15 : 45;
  return { payBy: addDays(acceptedOn, limitDays), acceptedOn, limitDays };
}

/** The sentence that refuses a due date past the pay-by day, or null. `fmt` formats a date like "8 Jan". */
export function msmeDueProblem(dueDate: string, s: Supplier, pay: ReturnType<typeof msmePayBy>, fmt: (day: string) => string): string | null {
  if (!pay || dueDate <= pay.payBy) return null;
  return `${s.name} is a ${s.msme} enterprise (MSME), so pay by ${fmt(pay.payBy)}: ${pay.limitDays} days after the goods arrived on ${fmt(pay.acceptedOn)}.`;
}
