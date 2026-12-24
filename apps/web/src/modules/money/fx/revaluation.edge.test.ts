import { reverseJournal, type Journal } from "@enzi/domain/finance/journal";
import { revaluationDraft } from "@enzi/domain/finance/fx-revaluation";
import { addDays } from "@enzi/domain/sales/case";

import { invoiceRepo } from "../../buying/invoices/data";
import { jobberBillRepo } from "../../buying/jobber-bills/data";
import { fxRepo } from "../../buying/masters";
import { poRepo } from "../../buying/purchase-orders/data";
import { receiptRepo } from "../../buying/receipts/data";
import { journalRepo, periodRepo, postJournals } from "../data";
import { approveRunNow, bankListNow, createRun, markPaidNow } from "../payment-runs/data";
import { postNewEvents } from "../posting";
import { loadRevaluation, postRevaluation } from "./revaluation";

// E24.6, R5 to R7 through the stores. The seed's INV-000004 is an open India invoice of ₹23,788.80; INV-000010 is USD 1 December.
const DEC = "co-sg-2026-09";
const JAN = "co-sg-2026-10";
const D = "2026-12-31";
const AT = "2027-01-05T10:00:00.000Z";
const as = (role: "finance" | "founder" | "auditor") => ({ user: { id: `usr-${role}`, name: role, role }, at: AT });
const finance = as("finance");
const ALL = { pageSize: 10_000 } as const;

const journals = async (): Promise<Journal[]> => (await journalRepo.list(ALL)).items;
const view = async (periodId = DEC) => {
  const r = await loadRevaluation(periodId);
  if (!r.ok) throw new Error(r.error);
  return r.view;
};
const run = async (periodId = DEC) => {
  const r = await postRevaluation(periodId, finance);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const refused = async (error: RegExp, ctx = finance, periodId = DEC) => {
  const before = await journals();
  expect(await postRevaluation(periodId, ctx)).toEqual({ ok: false, error: expect.stringMatching(error) });
  expect(await journals()).toEqual(before);
};
const addRate = (from: string, date: string, rate: number) => fxRepo.createWithId(`fx-${from}-${date}`, { from, to: "SGD", date, rate } as never);
const lines = (j: Journal) => j.lines.map((l) => [l.account, l.debit, l.credit, l.fx]);
const unbalanced = (all: Journal[]) => all.filter((j) => j.lines.reduce((s, l) => s + l.debit - l.credit, 0) !== 0).map((j) => j.number);

/** A copy of a seed record with some fields changed. */
const copyOf = <T extends object>(record: T | undefined | null, over: object) => {
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = record as T & { id: string; createdAt: string; updatedAt: string };
  return { ...rest, ...over } as never;
};
const addInvoice = async (id: string, invoiceDate: string) => invoiceRepo.createWithId(id, copyOf(await invoiceRepo.get("inv-000010"), { number: id.toUpperCase(), status: "approved", invoiceDate }));
const addBill = (id: string, billDate: string) =>
  jobberBillRepo.createWithId(id, {
    number: id.toUpperCase(), supplierId: "sup-threadline", companyId: "co-in", supplierRef: id, billDate, taxPct: 5,
    lines: [{ orderId: "prd-x", orderNumber: "PRD-X", jobId: "job-1", challan: "CH-1", stage: "Embroidery", qty: 690, rate: 6 }], status: "approved", history: [],
  } as never);
/** Writes this month's first revaluation without its reversal, as if the second write had failed. */
const postWithoutReversal = async () => {
  const v = await view();
  const r = await postJournals([{ ...revaluationDraft({ periodId: DEC, date: D, n: 1, currencies: v.currencies })!, by: "usr-finance", at: AT }], finance);
  if (!r.ok) throw new Error("not posted");
  return r.posted[0]!;
};
const pay = async (payDate: string) => {
  const invoice = (await invoiceRepo.get("inv-000004"))!;
  const made = await createRun({ companyId: "co-sg", currency: "INR", payDate, items: [{ supplierId: invoice.supplierId, invoiceIds: [invoice.id], creditNoteIds: [] }] }, finance);
  if (!made.ok) throw new Error(made.error);
  expect(await approveRunNow(made.id, as("founder"))).toEqual({ ok: true });
  expect((await bankListNow(made.id, finance)).ok).toBe(true);
  expect(await markPaidNow(made.id, payDate, (await fxRepo.list(ALL)).items, finance)).toEqual({ ok: true });
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(AT));
});
afterEach(() => vi.useRealTimers());

describe("what a month holds (edges)", () => {
  it.each([[D, false], ["2027-01-01", true]])("an invoice paid on %s: still revalued is %s", async (paidOn, stays) => {
    await postNewEvents(finance);
    await pay(paidOn);
    expect((await view()).items.some((i) => i.id === "inv-000004")).toBe(stays);
  });

  it("an invoice dated D is in, one dated D + 1 is out and does not block", async () => {
    await addInvoice("inv-last-day", D);
    await postNewEvents(finance);
    await addInvoice("inv-next-day", "2027-01-01");
    const seen = (await view()).items.map((i) => i.id);
    expect([seen.includes("inv-last-day"), seen.includes("inv-next-day")]).toEqual([true, false]);
    await run();
    await postNewEvents(finance);
    expect((await view()).items.map((i) => i.id)).not.toContain("inv-next-day");
    expect((await view()).done).toBe(true);
  });

  it("an India order paid in USD, less TDS: the USD owed at the USD rate, against the rupee-tagged booking", async () => {
    const invoice = (await invoiceRepo.get("inv-000004"))!;
    await poRepo.update(invoice.poId, { currency: "USD" });
    await invoiceRepo.update(invoice.id, { tds: { section: "194C", pct: 2, base: 20160, taxedBase: 20160, amount: 403, caughtUp: [], deductedOn: "2026-12-03", note: "Test TDS." } as never });
    await postNewEvents(finance);
    const sg = (await journals()).find((j) => j.companyId === "co-sg" && j.source !== "manual" && j.source.id === invoice.id)!;
    const payable = sg.lines.find((l) => l.account === "2000")!;
    expect(payable.fx!.currency).toBe("INR");
    // 20,160.00 + 18 % tax 3,628.80 - TDS 403.00 = USD 23,385.80, at 1.35 (8 December) = SGD 31,570.83.
    expect((await view()).items.find((i) => i.id === invoice.id)).toMatchObject({ currency: "USD", foreignMinor: 2_338_580, bookedMinor: payable.credit, valueMinor: 3_157_083, differenceMinor: 3_157_083 - payable.credit });
  });
});

describe("postRevaluation (edges)", () => {
  it("posts a loss and a gain in one journal; the pair and the whole ledger balance and net to 0", async () => {
    await postNewEvents(finance);
    await addRate("USD", D, 1.3);
    const v = await view();
    const by = (c: string) => v.currencies.find((x) => x.currency === c)!;
    expect(by("USD").toPostMinor).toBeLessThan(0);
    expect(by("INR").toPostMinor).toBeGreaterThan(0);
    expect(by("INR").rateDate).toBe("2026-12-08");
    const { posted, reversed } = await run();
    const all = await journals();
    const [reval, back] = [posted[0], reversed[0]].map((n) => all.find((j) => j.number === n)!) as [Journal, Journal];
    expect(lines(reval)).toEqual(expect.arrayContaining([
      ["2000", -by("USD").toPostMinor, 0, { currency: "USD", amount: 0 }], ["4900", 0, -by("USD").toPostMinor, { currency: "USD", amount: 0 }],
      ["6900", by("INR").toPostMinor, 0, { currency: "INR", amount: 0 }], ["2000", 0, by("INR").toPostMinor, { currency: "INR", amount: 0 }],
    ]));
    expect(lines(back)).toEqual(reval.lines.map((l) => [l.account, l.credit, l.debit, l.fx]));
    expect([reval.date, back.date]).toEqual([D, "2027-01-01"]);
    expect(unbalanced(all)).toEqual([]);
  });

  it("two runs at once post one pair", async () => {
    await postNewEvents(finance);
    const [a, b] = await Promise.all([run(), run()]);
    expect([a.posted.length, a.reversed.length, b.posted.length, b.reversed.length]).toEqual([1, 1, 0, 0]);
    expect((await view()).journals).toHaveLength(1);
  });

  it("repairs the missing reversal first, then posts the extra of a changed rate with its own", async () => {
    await postNewEvents(finance);
    const stuck = await postWithoutReversal();
    await addRate("USD", D, 1.4);
    const { posted, reversed } = await run();
    expect([posted.length, reversed.length]).toEqual([1, 2]);
    const all = await journals();
    const pick = (n: string) => all.find((j) => j.number === n)!;
    expect(reversed.map((n) => [pick(n).reversalOf, pick(n).date])).toEqual([[stuck.number, "2027-01-01"], [posted[0], "2027-01-01"]]);
    expect(pick(posted[0]!).lines.every((l) => l.fx?.currency === "USD")).toBe(true);
    expect(await run()).toEqual({ ok: true, posted: [], reversed: [] });
  });

  it.each([[addDays(D, -1), 1], [D, 1], ["2027-01-01", 0], ["2027-01-05", 0]])("V1: a revaluation reversed on %s is posted again %d time(s)", async (date, times) => {
    await postNewEvents(finance);
    const first = await postWithoutReversal();
    const made = reverseJournal(first, date, "usr-finance", "by hand", await journals(), AT);
    if (!made.ok) throw new Error(made.error);
    expect((await postJournals([made.patch.journal], finance)).ok).toBe(true);
    expect((await view()).done).toBe(times === 0);
    const again = await run();
    expect([again.posted.length, again.reversed.length]).toEqual([times, times]);
    expect((await view()).done).toBe(true);
  });

  it("November's pair does not count as already posted in December", async () => {
    await postNewEvents(finance);
    await addRate("EUR", "2026-11-30", 1.5);
    const before = (await view()).currencies;
    const nov = await run("co-sg-2026-08");
    expect([nov.posted.length, nov.reversed.length]).toEqual([1, 1]);
    expect((await view()).currencies).toEqual(before);
  });

  it("V2: an unposted payable of India blocks from the first to the last day of the month only", async () => {
    await postNewEvents(finance);
    await addBill("jb-nov", "2026-11-30");
    await addBill("jb-jan", "2027-01-01");
    await run();
    await addBill("jb-first", "2026-12-01");
    await refused(/not posted yet/);
    await postNewEvents(finance);
    await run();
    await addBill("jb-last", D);
    await refused(/not posted yet/);
  });

  it("V2: an unposted India receipt does not block, a Singapore one does", async () => {
    await postNewEvents(finance);
    const receipts = (await receiptRepo.list(ALL)).items.filter((r) => r.status === "posted");
    const pos = (await poRepo.list(ALL)).items;
    const add = async (companyId: string) => {
      const from = receipts.find((r) => pos.find((p) => p.id === r.poId)?.companyId === companyId);
      expect(from).toBeDefined();
      await receiptRepo.createWithId(`rcp-${companyId}`, copyOf(from, { number: `GRN-${companyId}`, receivedOn: "2026-12-15" }));
    };
    await add("co-in");
    await run();
    await add("co-sg");
    await refused(/not posted yet|still open/);
  });

  it("refuses the auditor, the India book and a month on its last day, and allows the day after", async () => {
    await postNewEvents(finance);
    await refused(/Only finance or the founder/, as("auditor") as never);
    await refused(/Only the Singapore book/, finance, "co-in-2026-09");
    await refused(/does not exist/, finance, "co-sg-1999-01");
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
    await refused(/has not ended/);
    vi.setSystemTime(new Date(2027, 0, 1, 12, 0));
    expect((await run()).posted).toHaveLength(1);
  });

  it("a closed or missing month on either date writes nothing, not even the missing reversal", async () => {
    await postNewEvents(finance);
    await postWithoutReversal();
    await addRate("USD", D, 1.4);
    await periodRepo.update(DEC, { status: "closed" });
    await refused(/co-sg-2026-09 is closed/);
    await periodRepo.update(DEC, { status: "open" });
    await periodRepo.update(JAN, { status: "closed" });
    await refused(/co-sg-2026-10 is closed/);
    await periodRepo.remove(JAN);
    await refused(/No period covers 2027-01-01/);
  });
});
