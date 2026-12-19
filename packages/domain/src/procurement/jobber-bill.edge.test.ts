import { describe, expect, it } from "vitest";

import { STARTER_CHART, type Book } from "../finance/books";
import { validateJournal } from "../finance/journal";
import type { RateRow } from "../finance/money";
import { postJobberBill, type JournalDraft, type PostResult } from "../finance/post-buying";
import { approveJobberBill, billTotals, recordJobberBill, unbilled, type BillableJob, type JobberBill, type RecordBillContext, type RecordBillInput } from "./jobber-bill";
import type { Actor } from "./requisition";

// E18.2 edges, from §2.5 R21-R25 and §6 E18.2 AC 1-5.
const sourcing: Actor = { id: "u1", name: "Asha", role: "sourcing" };
const finance: Actor = { id: "u2", name: "Farid", role: "finance" };
const founder: Actor = { id: "u3", name: "Vee", role: "founder" };
const at = "2026-12-19T10:00:00.000Z";
const TODAY = "2026-12-19";

const job = (over: Partial<BillableJob> = {}): BillableJob => ({
  orderId: "po-1", orderNumber: "PRD-000005", jobId: "job-1", challan: "JWC-000001", stage: "embroidery",
  jobberId: "sup-threadline", companyId: "co-in", good: 690, rate: 6, ...over,
});
const job2 = (over: Partial<BillableJob> = {}) => job({ jobId: "job-2", challan: "JWC-000002", ...over });
const T1 = { orderId: "po-1", jobId: "job-1" };
const T2 = { orderId: "po-1", jobId: "job-2" };
const jobbers = [{ id: "sup-threadline", name: "Threadline Embroidery Tiruppur" }, { id: "sup-kavya", name: "Kavya Apparels Tiruppur" }];
const ctxOf = (over: Partial<RecordBillContext> = {}): RecordBillContext => ({ jobs: [job()], bills: [], jobbers, ctx: { user: sourcing, at }, today: TODAY, ...over });
const base: RecordBillInput = { tick: [T1], supplierRef: "TE/118", billDate: "2026-12-18" };
const record = (over: Partial<RecordBillInput> = {}, c: Partial<RecordBillContext> = {}) => recordJobberBill({ ...base, ...over }, ctxOf(c));
const ok = (r: ReturnType<typeof recordJobberBill>): JobberBill => {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const bill = (over: Partial<RecordBillInput> = {}, c: Partial<RecordBillContext> = {}) => ok(record(over, c));
const line = (qty: number, rate: number) => ({ orderId: "po-1", orderNumber: "PRD-000005", jobId: "job-1", challan: "JWC-000001", stage: "embroidery", qty, rate });

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [
  { from: "INR", to: "SGD", date: "2026-12-01", rate: 0.015 },
  { from: "INR", to: "SGD", date: "2026-12-18", rate: 0.016 },
  { from: "INR", to: "SGD", date: "2026-12-19", rate: 0.017 },
];
const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};
const sides = (d: JournalDraft) => d.lines.map((l) => [l.account, l.debit, l.credit]);

describe("R21 unbilled", () => {
  it("after a partial bill of 500, recording bills only the remaining 190", () => {
    const first = bill();
    const partly: JobberBill = { ...first, lines: [{ ...first.lines[0]!, qty: 500 }] };
    const next = bill({ supplierRef: "TE/119" }, { bills: [partly] });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0]).toMatchObject({ qty: 190, rate: 6 });
    expect(billTotals(next)).toEqual({ net: 1140, gst: 57, total: 1197 });
  });

  it("a job whose pieces were all rejected or lost (good 0) is never billable and is refused", () => {
    expect(unbilled([job({ good: 0 })], [])).toEqual([]);
    expect(record({}, { jobs: [job({ good: 0 })] })).toEqual({ ok: false, error: "JWC-000001 has nothing left to bill." });
  });

  it("matches bills on order and job together: the same job id on another order is not reduced", () => {
    const other = job({ orderId: "po-2", orderNumber: "PRD-000006", challan: "JWC-000009" });
    const left = unbilled([job(), other], [bill()]);
    expect(left.map((j) => [j.orderId, j.good])).toEqual([["po-2", 690]]);
  });

  it("over-billed jobs (more on bills than good) are dropped, not shown as negative", () => {
    const b = bill();
    expect(unbilled([job({ good: 100 })], [b])).toEqual([]);
  });

  it("ticking the same job twice never bills more than its good pieces", () => {
    // Money rule (R21): billed qty per job never exceeds good received. A refusal is equally fine.
    const r = record({ tick: [T1, T1] });
    if (r.ok) expect(r.patch.lines.reduce((s, l) => s + l.qty, 0)).toBe(690);
  });
});

describe("R22 refusals, in sentence order", () => {
  it("no ticks comes before a blank ref and a bad date", () => {
    expect(record({ tick: [], supplierRef: "", billDate: "nope" })).toEqual({ ok: false, error: "Tick at least one job to bill." });
  });

  it("two jobbers comes before two companies and a blank ref", () => {
    const jobs = [job(), job2({ jobberId: "sup-kavya", companyId: "co-sg" })];
    expect(record({ tick: [T1, T2], supplierRef: " " }, { jobs })).toEqual({ ok: false, error: "Tick jobs of one jobber only." });
  });

  it("two companies comes before a blank ref", () => {
    const jobs = [job(), job2({ companyId: "co-sg" })];
    expect(record({ tick: [T1, T2], supplierRef: "" }, { jobs })).toEqual({ ok: false, error: "Bill jobs of one company at a time." });
  });

  it("a blank ref comes before an invalid date", () => {
    expect(record({ supplierRef: "\t ", billDate: "2026-02-30" })).toEqual({ ok: false, error: "Enter the number on the jobber's bill." });
  });

  it.each(["2026-02-30", "2026-13-01", "18-12-2026", "", "2027-02-29"])("an invalid date %j is refused as not real, even when it sorts after today", (billDate) => {
    expect(record({ billDate })).toEqual({ ok: false, error: "Give the bill date as a real date." });
  });

  it("tomorrow is refused even for a duplicate ref; today is accepted", () => {
    expect(record({ billDate: "2026-12-20" }, { bills: [bill()] })).toEqual({ ok: false, error: "A bill cannot be dated in the future." });
    const r = record({ billDate: TODAY });
    expect(r.ok && r.patch.billDate).toBe(TODAY);
  });

  it("a duplicate ref after trimming and case-folding ('te/118 ' = 'TE/118') comes before nothing-left", () => {
    expect(record({ supplierRef: "te/118 " }, { bills: [bill()] })).toEqual({
      ok: false,
      error: "Threadline Embroidery Tiruppur bill te/118 is already recorded as JB-000001.",
    });
  });

  it("the same ref from another jobber is not a duplicate", () => {
    const kavya = job2({ jobberId: "sup-kavya" });
    const r = record({ tick: [T2] }, { jobs: [job(), kavya], bills: [bill()] });
    expect(r.ok && r.patch.supplierId).toBe("sup-kavya");
  });

  it("a fully billed job, and a ticked job the screen does not know, have nothing left", () => {
    expect(record({ supplierRef: "TE/119" }, { bills: [bill()] })).toEqual({ ok: false, error: "JWC-000001 has nothing left to bill." });
    expect(record({ tick: [{ orderId: "po-9", jobId: "job-9" }] })).toEqual({ ok: false, error: "job-9 has nothing left to bill." });
  });

  it("stores the trimmed ref, tax 5, recorded status and one history line", () => {
    const b = bill({ supplierRef: "  TE/120  " });
    expect(b).toMatchObject({ supplierRef: "TE/120", taxPct: 5, status: "recorded", supplierId: "sup-threadline", companyId: "co-in" });
    expect(b.history).toHaveLength(1);
    expect(b.history[0]?.text).toBe("Asha recorded jobber bill JB-000001 (TE/120).");
  });
});

describe("R23 rounding", () => {
  it("rate 6.5 x 3 = 19.50; GST 0.975 rounds half-up to 0.98; total 20.48", () => {
    expect(billTotals({ taxPct: 5, lines: [line(3, 6.5)] })).toEqual({ net: 19.5, gst: 0.98, total: 20.48 });
  });

  it("each line rounds at the paisa before the sum (2 x round2(1 x 0.005) = 0.02, not 0.01)", () => {
    expect(billTotals({ taxPct: 5, lines: [line(1, 0.005), line(1, 0.005)] }).net).toBe(0.02);
    expect(billTotals({ taxPct: 5, lines: [line(3, 0.335)] }).net).toBe(1.01);
  });

  it("GST just below half a paisa rounds down (net 0.09 -> GST 0.00)", () => {
    expect(billTotals({ taxPct: 5, lines: [line(1, 0.09)] })).toEqual({ net: 0.09, gst: 0, total: 0.09 });
  });
});

describe("numbering", () => {
  it("continues JB- after the highest number, keeping gaps and ignoring other prefixes", () => {
    const first = bill();
    const others: JobberBill[] = [
      { ...first, number: "JB-000007", supplierRef: "TE/7" },
      { ...first, number: "JB-000003", supplierRef: "TE/3" },
      { ...first, number: "INV-000099", supplierRef: "TE/99" },
    ];
    const r = record({ tick: [T2], supplierRef: "TE/200" }, { jobs: [job(), job2()], bills: others });
    expect(r.ok && r.patch.number).toBe("JB-000008");
  });
});

describe("R24 approve", () => {
  it("founder approves once, appending a second history line; a second approval is refused", () => {
    const b = bill();
    const r = approveJobberBill(b, { user: founder, at });
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.status).toBe("approved");
    expect(r.patch.history.map((h) => h.text)).toEqual(["Asha recorded jobber bill JB-000001 (TE/118).", "Vee approved jobber bill JB-000001."]);
    expect(approveJobberBill({ ...b, ...r.patch }, { user: finance, at })).toEqual({ ok: false, error: "JB-000001 is already approved." });
  });
});

describe("R25 posting", () => {
  const approved = (b: JobberBill = bill()): JobberBill => ({ ...b, status: "approved" });

  it("a recorded bill does not post", () => {
    expect(postJobberBill({ rates, books, bill: bill() })).toEqual({ refusal: "The bill is not approved yet." });
  });

  it("the worked example posts Dr 1330 4,140.00 / Dr 1400 207.00 / Cr 2500 4,347.00 in IN", () => {
    const [inDraft] = drafts(postJobberBill({ rates, books, bill: approved() }));
    expect(inDraft).toMatchObject({ companyId: "co-in", date: "2026-12-18", memo: "JB-000001 approved", source: { type: "jobber-bill", id: "jb-1", key: "jobber-bill:jb-1:in" } });
    expect(sides(inDraft!)).toEqual([["1330", 414000, 0], ["1400", 20700, 0], ["2500", 0, 434700]]);
    expect(inDraft!.lines[2]?.fx).toEqual({ currency: "INR", amount: 434700 });
  });

  it("the SG pair uses the INR->SGD rate on the bill date, not an earlier or later one", () => {
    const [, sg] = drafts(postJobberBill({ rates, books, bill: approved() }));
    // 434700 x 0.016 = 6955.2 -> 6955 (0.015 would give 6521, 0.017 would give 7390).
    expect(sg).toMatchObject({ companyId: "co-sg", date: "2026-12-18", source: { key: "jobber-bill:jb-1:sg" } });
    expect(sides(sg!)).toEqual([["1250", 6955, 0], ["2000", 0, 6955]]);
    expect(sg!.lines.every((l) => l.fx?.currency === "INR" && l.fx.amount === 434700)).toBe(true);
  });

  it("GST rounding at the paisa reaches the journal: 3 x 6.50 posts 1950 / 98 / 2048", () => {
    const b = approved({ ...bill(), lines: [line(3, 6.5)] });
    const [inDraft] = drafts(postJobberBill({ rates, books, bill: b }));
    expect(sides(inDraft!)).toEqual([["1330", 1950, 0], ["1400", 98, 0], ["2500", 0, 2048]]);
  });

  it("an SG company bill posts one SGD draft against 2000 at the bill-date rate", () => {
    const sgBill = approved(bill({}, { jobs: [job({ companyId: "co-sg" })] }));
    const ds = drafts(postJobberBill({ rates, books, bill: sgBill }));
    expect(ds).toHaveLength(1);
    expect(ds[0]?.companyId).toBe("co-sg");
    // 414000 x 0.016 = 6624; 20700 x 0.016 = 331.2 -> 331; total 6955.
    expect(sides(ds[0]!)).toEqual([["1330", 6624, 0], ["1400", 331, 0], ["2000", 0, 6955]]);
  });

  it("a missing rate or book gives the existing refusal sentences", () => {
    expect(postJobberBill({ rates: rates.filter((r) => r.date > "2026-12-18"), books, bill: approved() })).toEqual({ refusal: "Add the INR→SGD rate for 2026-12-18" });
    expect(postJobberBill({ rates, books: [book("co-sg", "SGD")], bill: approved() })).toEqual({ refusal: "There is no book for co-in." });
    expect(postJobberBill({ rates, books: [book("co-in", "INR")], bill: approved() })).toEqual({ refusal: "There is no book for co-sg." });
  });

  it("a zero-rate bill posts no drafts", () => {
    expect(postJobberBill({ rates, books, bill: approved({ ...bill(), lines: [line(10, 0)] }) })).toEqual({ drafts: [] });
  });

  it("validateJournal passes on every draft against its own book and the starter chart (1330 included)", () => {
    const cases = [approved(), approved({ ...bill(), lines: [line(3, 6.5)] }), approved(bill({}, { jobs: [job({ companyId: "co-sg" })] }))];
    for (const b of cases)
      for (const d of drafts(postJobberBill({ rates, books, bill: b }))) {
        const bk = books.find((x) => x.companyId === d.companyId)!;
        expect(validateJournal(d, bk, STARTER_CHART), `${b.companyId} ${d.source.key}`).toBeUndefined();
      }
  });
});
