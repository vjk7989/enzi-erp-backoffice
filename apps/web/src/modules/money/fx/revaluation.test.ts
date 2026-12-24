import { invoiceRepo } from "../../buying/invoices/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { fxRepo } from "../../buying/masters";
import { journalRepo, lockRepo, periodRepo, postJournals } from "../data";
import { approveRunNow, bankListNow, createRun, markPaidNow } from "../payment-runs/data";
import { postNewEvents } from "../posting";
import { revaluationDraft } from "@enzi/domain/finance/fx-revaluation";
import { reverseJournal } from "@enzi/domain/finance/journal";
import { loadRevaluation, postRevaluation } from "./revaluation";

const DEC = "co-sg-2026-09";
const AT = "2027-01-05T10:00:00.000Z";
const finance = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" as const }, at: AT };
const ALL = { pageSize: 10_000 } as const;
const journals = async () => (await journalRepo.list(ALL)).items;
const view = async () => {
  const r = await loadRevaluation(DEC);
  if (!r.ok) throw new Error(r.error);
  return r.view;
};
/** Everything posted. The seed keeps one December exception, a short India till, which must not block. */
const ready = () => postNewEvents(finance);
const lines = async (number: string) => (await journals()).find((j) => j.number === number)!.lines.map((l) => [l.account, l.debit, l.credit]);
const run = async () => {
  const r = await postRevaluation(DEC, finance);
  if (!r.ok) throw new Error(r.error);
  return r;
};
/** A January payment of the open INR invoice inv-000004 at a new rate; returns the payment's journal lines. */
const payInJanuary = async () => {
  await fxRepo.createWithId("fx-inr-jan", { from: "INR", to: "SGD", date: "2027-01-04", rate: 0.017 } as never);
  const invoice = (await invoiceRepo.get("inv-000004"))!;
  const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2027-01-05", items: [{ supplierId: invoice.supplierId, invoiceIds: [invoice.id], creditNoteIds: [] }] }, finance);
  if (!made.ok) throw new Error(made.error);
  const founder = { user: { id: "usr-founder", name: "Founder", role: "founder" as const }, at: AT };
  expect(await approveRunNow(made.id, founder)).toEqual({ ok: true });
  expect((await bankListNow(made.id, finance)).ok).toBe(true);
  const before = new Set((await journals()).map((j) => j.number));
  expect(await markPaidNow(made.id, "2027-01-05", (await fxRepo.list(ALL)).items, finance)).toEqual({ ok: true });
  return (await journals()).filter((j) => !before.has(j.number)).map((j) => j.lines.map((l) => [l.account, l.debit, l.credit]));
};
const refused = async (error: RegExp, ctx: Parameters<typeof postRevaluation>[1] = finance) => {
  const before = (await journals()).length;
  expect(await postRevaluation(DEC, ctx)).toEqual({ ok: false, error: expect.stringMatching(error) });
  expect((await journals()).length).toBe(before);
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(AT));
});
afterEach(() => vi.useRealTimers());

describe("postRevaluation", () => {
  it("posts on the month end with the mirror the next day, once, then only the extra", async () => {
    await ready();
    const first = await postRevaluation(DEC, finance);
    if (!first.ok) throw new Error(first.error);
    expect([first.posted.length, first.reversed.length]).toEqual([1, 1]);
    const all = await journals();
    const reval = all.find((j) => j.number === first.posted[0])!;
    const back = all.find((j) => j.number === first.reversed[0])!;
    expect(reval).toMatchObject({ date: "2026-12-31", source: { type: "fx-revaluation", id: DEC, key: `fx-revaluation:${DEC}:1` } });
    expect(back).toMatchObject({ date: "2027-01-01", reversalOf: reval.number });
    expect(back.lines.map((l) => [l.account, l.debit, l.credit])).toEqual(reval.lines.map((l) => [l.account, l.credit, l.debit]));
    expect((await view()).done).toBe(true);
    expect(await postRevaluation(DEC, finance)).toEqual({ ok: true, posted: [], reversed: [] });

    await fxRepo.createWithId("fx-usd-late", { from: "USD", to: "SGD", date: "2026-12-31", rate: 1.36 } as never);
    const usd = (await view()).currencies.find((c) => c.currency === "USD")!;
    expect(usd.toPostMinor).toBe(usd.differenceMinor - usd.postedMinor);
    const second = await postRevaluation(DEC, finance);
    if (!second.ok) throw new Error(second.error);
    const extra = (await journals()).find((j) => j.number === second.posted[0])!;
    expect(extra.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["6900", usd.toPostMinor, 0], ["2000", 0, usd.toPostMinor]]);
    expect((await view()).done).toBe(true);
  });

  it("repairs a missing reversal before anything else", async () => {
    await ready();
    const v = await view();
    const draft = revaluationDraft({ periodId: DEC, date: v.date, n: 1, currencies: v.currencies })!;
    await postJournals([{ ...draft, by: finance.user.id, at: AT }], finance);
    expect((await view()).done).toBe(false);
    expect(await postRevaluation(DEC, finance)).toEqual({ ok: true, posted: [], reversed: [expect.any(String)] });
    expect((await view()).done).toBe(true);
  });

  it("posts only the extra for an invoice added after the first run", async () => {
    await ready();
    await run();
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = (await invoiceRepo.get("inv-000010"))!;
    await invoiceRepo.createWithId("inv-late", { ...copy, number: "INV-LATE", status: "approved" } as never);
    await postNewEvents(finance);
    const added = (await view()).items.find((i) => i.id === "inv-late")!;
    expect(added.differenceMinor).toBeGreaterThan(0);
    const second = await run();
    expect(await lines(second.posted[0]!)).toEqual([["6900", added.differenceMinor, 0], ["2000", 0, added.differenceMinor]]);
  });

  it("posts again when a revaluation was reversed on or before the period end", async () => {
    await ready();
    const v = await view();
    const draft = revaluationDraft({ periodId: DEC, date: v.date, n: 1, currencies: v.currencies })!;
    await postJournals([{ ...draft, by: finance.user.id, at: AT }], finance);
    const made = reverseJournal((await view()).journals[0]!, v.date, finance.user.id, "wrong rate", await journals(), AT);
    if (!made.ok) throw new Error(made.error);
    await postJournals([made.patch.journal], finance);
    expect((await view()).done).toBe(false);
    const again = await run();
    expect([again.posted.length, again.reversed.length]).toEqual([1, 1]);
    expect((await view()).journals[1]!.source).toMatchObject({ key: `fx-revaluation:${DEC}:2` });
    expect(await lines(again.posted[0]!)).toEqual(draft.lines.map((l) => [l.account, l.debit, l.credit]));
    expect((await view()).done).toBe(true);
  });

  it("leaves the realised FX of a later payment as it is without a revaluation", async () => {
    await ready();
    const without = await payInJanuary();
    localStorage.clear();
    await ready();
    await run();
    const withPair = await payInJanuary();
    expect(withPair).toEqual(without);
    expect(without.flat().map((l) => l[0])).toContain("6900");
  });

  it("blocks on an exception of a payable document in either company", async () => {
    // An India order in USD with no USD to rupee rate: the invoice cannot post.
    await poRepo.update((await invoiceRepo.get("inv-000004"))!.poId, { currency: "USD" });
    for (const r of (await fxRepo.list(ALL)).items) if (r.from === "USD" && r.to === "INR") await fxRepo.remove(r.id);
    await ready();
    expect((await journals()).some((j) => j.source !== "manual" && j.source.id === "inv-000004")).toBe(false);
    await refused(/posting exception is still open|posting exceptions are still open/);
  });

  it("values an India order in the supplier's currency, not the rupees on 2000", async () => {
    const target = (await invoiceRepo.get("inv-000004"))!;
    expect((await poRepo.get(target.poId))!.companyId).toBe("co-in");
    await poRepo.update(target.poId, { currency: "USD" });
    await ready();
    expect((await view()).items.find((i) => i.id === "inv-000004")!.currency).toBe("USD");
  });

  const lock = (module: "money" | "buying", through: string) => lockRepo.createWithId(`co-sg:${module}`, { companyId: "co-sg", module, through, history: [] });

  it.each(["2026-12-31", "2027-01-01", "2027-01-31"])("refuses and writes nothing when money is locked through %s", async (through) => {
    await ready();
    await lock("money", through);
    await refused(new RegExp(`^Money is locked to ${through} for .+; nothing can be posted on 2026-12-31\\.$`));
  });

  it("is not blocked by a buying lock", async () => {
    await ready();
    await lock("buying", "2027-01-31");
    expect((await run()).posted).toHaveLength(1);
  });

  it("counts an India bill, drafted in both books, as one source event", async () => {
    await ready();
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = (await invoiceRepo.get("inv-000004"))!;
    await invoiceRepo.createWithId("inv-india-late", { ...copy, number: "INV-INDIA-LATE" } as never);
    await refused(/^1 source event is not posted yet/);
  });

  it("writes nothing on a refusal", async () => {
    await refused(/not posted yet/);
    await ready();
    await refused(/Only finance or the founder/, { user: { id: "u", name: "S", role: "sourcing" }, at: AT });
    vi.setSystemTime(new Date("2026-12-31T06:00:00.000Z"));
    await refused(/has not ended/);
    vi.setSystemTime(new Date(AT));

    await periodRepo.update("co-sg-2026-10", { status: "closed" });
    await refused(/co-sg-2026-10 is closed/);
    await periodRepo.remove("co-sg-2026-10");
    await refused(/No period covers 2027-01-01/);
    for (const r of (await fxRepo.list(ALL)).items) if (r.from === "EUR" && r.to === "SGD") await fxRepo.remove(r.id);
    await refused(/EUR→SGD rate for 2026-12-31/);
  });
});
