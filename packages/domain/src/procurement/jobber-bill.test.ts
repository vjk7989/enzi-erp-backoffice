import { describe, expect, it } from "vitest";

import type { Book } from "../finance/books";
import type { RateRow } from "../finance/money";
import { postJobberBill, type JournalDraft } from "../finance/post-buying";
import { approveJobberBill, billTotals, recordJobberBill, unbilled, type BillableJob, type JobberBill, type RecordBillContext } from "./jobber-bill";
import type { Actor } from "./requisition";

const sourcing: Actor = { id: "u1", name: "Asha", role: "sourcing" };
const finance: Actor = { id: "u2", name: "Farid", role: "finance" };
const at = "2026-12-19T10:00:00.000Z";
const TODAY = "2026-12-19";

const job = (over: Partial<BillableJob> = {}): BillableJob => ({
  orderId: "po-1", orderNumber: "PRD-000005", jobId: "job-1", challan: "JWC-000001", stage: "embroidery",
  jobberId: "sup-threadline", companyId: "co-in", good: 690, rate: 6, ...over,
});
const jobbers = [{ id: "sup-threadline", name: "Threadline Embroidery Tiruppur" }, { id: "sup-kavya", name: "Kavya Apparels Tiruppur" }];
const ctxOf = (over: Partial<RecordBillContext> = {}): RecordBillContext => ({ jobs: [job()], bills: [], jobbers, ctx: { user: sourcing, at }, today: TODAY, ...over });
const input = { tick: [{ orderId: "po-1", jobId: "job-1" }], supplierRef: "TE/118", billDate: "2026-12-18" };
const record = (over: Partial<typeof input> = {}, c: Partial<RecordBillContext> = {}) => recordJobberBill({ ...input, ...over }, ctxOf(c));
const bill = (c: Partial<RecordBillContext> = {}): JobberBill => {
  const r = record({}, c);
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const approved = (): JobberBill => ({ ...bill(), status: "approved" });

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [{ from: "INR", to: "SGD", date: "2026-12-18", rate: 0.016 }];
const sum = (d: JournalDraft, side: "debit" | "credit", account: string) => d.lines.filter((l) => l.account === account).reduce((s, l) => s + l[side], 0);

describe("unbilled", () => {
  it("bills only the rest of a partly billed job", () => {
    const b = bill();
    const partly: JobberBill = { ...b, lines: [{ ...b.lines[0]!, qty: 500 }] };
    expect(unbilled([job()], [partly])[0]!.good).toBe(190);
  });
  it("drops a fully billed job", () => {
    expect(unbilled([job()], [bill()])).toEqual([]);
  });
});

describe("recordJobberBill", () => {
  it("records 690 x 6 as JB-000001 with totals 4,140 / 207 / 4,347", () => {
    const b = bill();
    expect(b.number).toBe("JB-000001");
    expect(b.status).toBe("recorded");
    expect(b.lines[0]).toMatchObject({ qty: 690, rate: 6, challan: "JWC-000001" });
    expect(billTotals(b)).toEqual({ net: 4140, gst: 207, total: 4347 });
  });
  it("rate 6.5 x 3 rounds to 19.50", () => {
    expect(billTotals({ taxPct: 5, lines: [{ ...bill().lines[0]!, qty: 3, rate: 6.5 }] }).net).toBe(19.5);
  });
  it("numbers continue after the last bill", () => {
    const first = bill();
    const r = record({ supplierRef: "TE/119", tick: [{ orderId: "po-1", jobId: "job-2" }] }, { bills: [first], jobs: [job(), job({ jobId: "job-2", challan: "JWC-000002" })] });
    expect(r.ok && r.patch.number).toBe("JB-000002");
  });
  it("refuses two jobbers", () => {
    const jobs = [job(), job({ jobId: "job-2", jobberId: "sup-kavya" })];
    const r = record({ tick: [{ orderId: "po-1", jobId: "job-1" }, { orderId: "po-1", jobId: "job-2" }] }, { jobs });
    expect(r).toEqual({ ok: false, error: "Tick jobs of one jobber only." });
  });
  it("refuses two companies", () => {
    const jobs = [job(), job({ jobId: "job-2", companyId: "co-sg" })];
    const r = record({ tick: [{ orderId: "po-1", jobId: "job-1" }, { orderId: "po-1", jobId: "job-2" }] }, { jobs });
    expect(r).toEqual({ ok: false, error: "Bill jobs of one company at a time." });
  });
  it("refuses nothing ticked, a missing number and bad dates", () => {
    expect(record({ tick: [] })).toEqual({ ok: false, error: "Tick at least one job to bill." });
    expect(record({ supplierRef: "  " })).toEqual({ ok: false, error: "Enter the number on the jobber's bill." });
    expect(record({ billDate: "2026-02-30" })).toEqual({ ok: false, error: "Give the bill date as a real date." });
  });
  it("refuses a bill dated tomorrow", () => {
    expect(record({ billDate: "2026-12-20" })).toEqual({ ok: false, error: "A bill cannot be dated in the future." });
  });
  it("refuses a duplicate number, ignoring case and spaces", () => {
    const r = record({ supplierRef: "  te/118 " }, { bills: [bill()] });
    expect(r).toEqual({ ok: false, error: "Threadline Embroidery Tiruppur bill te/118 is already recorded as JB-000001." });
  });
  it("refuses a job with nothing left", () => {
    expect(record({ supplierRef: "TE/119" }, { bills: [bill()] })).toEqual({ ok: false, error: "JWC-000001 has nothing left to bill." });
  });
  it("refuses a role that cannot record", () => {
    const r = record({}, { ctx: { user: { id: "u3", name: "Wes", role: "warehouse" }, at } });
    expect(r).toEqual({ ok: false, error: "Only sourcing, finance or the founder can record a jobber bill." });
  });
});

describe("approveJobberBill", () => {
  it("lets finance approve once", () => {
    const b = bill();
    const r = approveJobberBill(b, { user: finance, at });
    expect(r.ok && r.patch.status).toBe("approved");
    expect(approveJobberBill({ ...b, status: "approved" }, { user: finance, at })).toEqual({ ok: false, error: "JB-000001 is already approved." });
  });
  it("refuses sourcing", () => {
    expect(approveJobberBill(bill(), { user: sourcing, at })).toEqual({ ok: false, error: "Only finance or the founder can approve a jobber bill." });
  });
});

describe("postJobberBill", () => {
  it("posts Dr 1330 4,140.00, Dr 1400 207.00, Cr 2500 4,347.00 in IN plus the SG pair", () => {
    const r = postJobberBill({ rates, books, bill: approved() });
    if ("refusal" in r) throw new Error(r.refusal);
    const [inDraft, sg] = r.drafts;
    expect(r.drafts).toHaveLength(2);
    expect(inDraft!.source.type).toBe("jobber-bill");
    expect(sum(inDraft!, "debit", "1330")).toBe(414000);
    expect(sum(inDraft!, "debit", "1400")).toBe(20700);
    expect(sum(inDraft!, "credit", "2500")).toBe(434700);
    expect(sum(sg!, "debit", "1250")).toBe(sum(sg!, "credit", "2000"));
    expect(sum(sg!, "debit", "1250")).toBe(Math.round(434700 * 0.016));
  });
  it("does not post a recorded bill", () => {
    expect(postJobberBill({ rates, books, bill: bill() })).toEqual({ refusal: "The bill is not approved yet." });
  });
  it("gives the existing refusal when the INR to SGD rate is missing", () => {
    expect(postJobberBill({ rates: [], books, bill: approved() })).toEqual({ refusal: "Add the INR→SGD rate for 2026-12-18" });
  });
});
