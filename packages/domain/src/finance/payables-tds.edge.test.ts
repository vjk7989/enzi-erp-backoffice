// E20.6 edges: TDS-net payables in the domain (due list, ageing, run netting, advance room, credit room, bank list). Ruling B5:
// a payable whose TDS takes the whole bill (totalMinor 0) is not due.
import { describe, expect, it } from "vitest";

import type { Ctx } from "../procurement/requisition";
import { apAgeing, paymentsDue, type PayableInvoice, type PayableNote } from "./payables";
import { approveRun, generateBankList, makeRun, type Payee, type PaymentRun, type RunData, type RunInput } from "./payment-run";
import { applyCreditProblem, settlesInvoice } from "./vendor-credit";

const AT = "2026-12-22T10:00:00Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah", role: "finance" }, at: AT };
const SUJITH: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const TODAY = "2026-12-22";

/** INV-000007 after 194C: gross ₹2,64,600, TDS ₹5,040, owed ₹2,59,560 (paise). */
const GROSS = 26_460_000;
const TDS = 504_000;
const NET = GROSS - TDS;
const tdsInv = (over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id: "inv-7", number: "INV-000007", supplierId: "sup-kavya", poId: "po-206", dueDate: "2026-12-28", status: "approved", currency: "INR",
  totalMinor: NET, grossMinor: GROSS, tdsMinor: TDS, ...over,
});
const plainInv = (over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id: "inv-6", number: "INV-000006", supplierId: "sup-kavya", poId: "po-205", dueDate: "2026-12-29", status: "approved", currency: "INR", totalMinor: 1_000_000, ...over,
});
const credit = (id: string, totalMinor: number, over: Partial<PayableNote> = {}): PayableNote => ({
  id, number: `DN-${id}`, supplierId: "sup-kavya", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-20", currency: "INR", totalMinor, ...over,
});
const advance = (id: string, totalMinor: number, over: Partial<PayableNote> = {}): PayableNote =>
  credit(id, totalMinor, { number: `ADV-${id}`, type: "advance", poId: "po-206", ...over });
const kavya: Payee = { id: "sup-kavya", name: "Kavya Apparels", status: "active", bank: { accountName: "Kavya", accountNo: "111", ifsc: "SBIN0000456", verifiedBy: "usr-sujith" } };
const data = (invoices: PayableInvoice[], notes: PayableNote[] = []): RunData => ({ invoices, notes, suppliers: [kavya], runs: [] });
const input = (invoiceIds: string[], creditNoteIds: string[] = []): RunInput => ({ companyId: "co-sg", currency: "INR", payDate: TODAY, items: [{ supplierId: "sup-kavya", invoiceIds, creditNoteIds }] });
const made = (r: ReturnType<typeof makeRun>): PaymentRun => {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};

describe("paymentsDue with TDS (B5)", () => {
  it("leaves out an approved payable whose TDS takes it all, keeps one with a single paisa owed", () => {
    const zero = tdsInv({ totalMinor: 0, tdsMinor: GROSS });
    const onePaisa = tdsInv({ id: "inv-8", number: "INV-000008", totalMinor: 1, tdsMinor: GROSS - 1 });
    expect(paymentsDue([zero, onePaisa, plainInv()], [], TODAY).map((i) => i.id)).toEqual(["inv-8", "inv-6"]);
  });
});

describe("apAgeing with TDS", () => {
  it("ages what we owe (the net), not the billed gross", () => {
    const [inr] = apAgeing([tdsInv(), plainInv()], [], "2027-01-10");
    expect(inr.suppliers).toEqual([expect.objectContaining({ supplierId: "sup-kavya", d1to30: NET + 1_000_000, total: NET + 1_000_000 })]);
    expect(inr.totals.total).toBe(NET + 1_000_000);
  });
});

describe("makeRun with TDS", () => {
  it("one supplier mixing a TDS invoice, a plain invoice and an applied credit nets on the TDS-net total", () => {
    const applied = credit("dn-1", 300_000, { appliedTo: "inv-7" });
    const run = made(makeRun(input(["inv-7", "inv-6"]), data([tdsInv(), plainInv()], [applied]), FARAH));
    expect(run.items).toEqual([expect.objectContaining({ invoiceIds: ["inv-7", "inv-6"], creditNoteIds: ["dn-1"], amountMinor: NET + 1_000_000 - 300_000 })]);
  });

  it("takes an advance on the order only while it fits the net room, not the gross", () => {
    const fits = made(makeRun(input(["inv-7"]), data([tdsInv()], [advance("a-1", NET - 1)]), FARAH));
    expect(fits.items[0]).toMatchObject({ creditNoteIds: ["a-1"], amountMinor: 1 });
    // One paisa over the net (still under the gross): left open, the run pays the full net.
    const over = made(makeRun(input(["inv-7"]), data([tdsInv()], [advance("a-2", NET + 1)]), FARAH));
    expect(over.items[0]).toMatchObject({ creditNoteIds: [], amountMinor: NET });
  });

  it("the bank list pays the net amount, never the gross", () => {
    const draft = made(makeRun(input(["inv-7"]), data([tdsInv()]), FARAH));
    const appr = approveRun(draft, SUJITH);
    if (!appr.ok) throw new Error(appr.error);
    const list = generateBankList({ ...draft, ...appr.patch }, [kavya], FARAH);
    if (!list.ok) throw new Error(list.error);
    expect(list.patch.csv).toContain("259560.00");
    expect(list.patch.csv).not.toContain("264600");
  });
});

describe("credit room with TDS", () => {
  it("after a partial credit, the rest of the net settles exactly; one paisa more is refused with the net left", () => {
    const first = credit("dn-1", 10_000_000, { appliedTo: "inv-7" });
    const rest = credit("dn-2", NET - 10_000_000);
    expect(applyCreditProblem(rest, tdsInv(), [first, rest], [], FARAH.user)).toBeUndefined();
    expect(settlesInvoice(rest, tdsInv(), [first, rest])).toBe(true);
    const over = credit("dn-3", NET - 10_000_000 + 1);
    expect(applyCreditProblem(over, tdsInv(), [first, over], [], FARAH.user)).toContain("more than the ₹1,59,560.00 left on INV-000007");
  });

  it("an advance against the TDS invoice uses the net room: the net fits and settles, net + 1 paisa is refused", () => {
    const exact = advance("a-1", NET);
    expect(applyCreditProblem(exact, tdsInv(), [exact], [], FARAH.user)).toBeUndefined();
    expect(settlesInvoice(exact, tdsInv(), [exact])).toBe(true);
    const over = advance("a-2", NET + 1);
    expect(applyCreditProblem(over, tdsInv(), [over], [], FARAH.user)).toContain("more than the ₹2,59,560.00 left");
  });
});
