/** Posting rules for work in progress (E19, ADR-201/202): job work leaves 1330 when an order closes; a written-off order's material goes to 5300. */
import { billTotals, type JobberBill } from "../procurement/jobber-bill";
import { round2 } from "../procurement/purchase-order";
import type { ProductionOrder } from "../production/order";
import type { Book } from "./books";
import { allocateUnits, convertUnits, rateOn, toMinor, type RateRow } from "./money";
import { buildDraft, dayOf, perDay, postGroups, type StockMovement, type StockPosting } from "./post-stock";
import type { CostEvent } from "./valuation";

type Order = Pick<ProductionOrder, "id" | "number" | "closeOut" | "writeOff">;

/** The later of the bill date and the day the order closed (a close-out or a write-off). */
export function wipClearanceDate(bill: Pick<JobberBill, "billDate">, order: Pick<ProductionOrder, "closeOut" | "writeOff">): string {
  const closed = order.writeOff?.at ?? order.closeOut?.closedAt;
  const day = closed ? dayOf(closed) : "";
  return day > bill.billDate ? day : bill.billDate;
}

/** The order's share of an approved bill leaves 1330: Dr 1300 / 1320 when closed by close-out, Dr 5300 when written off. Shares over the bill's orders add up to the bill's 1330 debit. */
export function postWipClearance(a: { rates: readonly RateRow[]; books: readonly Book[]; bill: JobberBill; order: Order }): StockPosting {
  const { bill, order } = a;
  if (bill.status !== "approved") return { refusal: "The bill is not approved yet." };
  const book = a.books.find((b) => b.companyId === bill.companyId);
  if (!book) return { refusal: `There is no book for ${bill.companyId}.` };
  const r = rateOn(a.rates, "INR", book.currency, bill.billDate);
  if (r === undefined) return { refusal: `Add the INR→${book.currency} rate for ${bill.billDate}` };
  const net = convertUnits(toMinor(billTotals(bill).net, "INR"), r);
  if (net <= 0) return { drafts: [] };
  const orderIds = [...new Set(bill.lines.map((l) => l.orderId))];
  const weights = orderIds.map((id) => bill.lines.filter((l) => l.orderId === id).reduce((s, l) => s + toMinor(round2(l.qty * l.rate), "INR"), 0));
  const share = allocateUnits(weights, net)[orderIds.indexOf(order.id)] ?? 0;
  if (share <= 0) return { drafts: [] };
  const inv = bill.companyId === "co-in" ? "1300" : bill.companyId === "co-sg" ? "1320" : undefined;
  const debit = order.writeOff ? "5300" : inv;
  if (!debit) return { refusal: `WIP cleared ${order.number} ${bill.number}: no inventory account for ${bill.companyId}.` };
  const d = buildDraft(bill.companyId, wipClearanceDate(bill, order), { type: "wip-clearance", id: `${order.id}:${bill.id}` }, `WIP cleared ${order.number} ${bill.number}`, [[debit, share]], [["1330", share]]);
  return typeof d === "string" ? { refusal: d } : { drafts: [d] };
}

/** A written-off order's consumption, valued at the average on the movement day: Dr 5300 / Cr 1310. */
export function postWipWriteOff(rows: readonly StockMovement[], events: readonly CostEvent[], order: Pick<ProductionOrder, "id" | "number">): StockPosting {
  const mine = rows.filter((m) => m.kind === "consumption" && m.refId === order.id);
  return postGroups(perDay(mine), events, undefined, "wip-write-off", () => `WIP write-off ${order.number}`, () => ["5300", "1310"]);
}
