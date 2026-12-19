/** E13.4 edge cases for the advance store and the runner source (rulings 2, 3, 3a; ADR-183). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localToday } from "@enzi/domain/dates";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { poRepo } from "../../buying/purchase-orders/data";
import { journalRepo } from "../data";
import { postOpening } from "../opening/data";
import { closePeriod } from "../periods/data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { advanceRepo, recordAdvance } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-test-fin", name: "Test Finance", role: "finance" }, at: AT };
const sourcing: Ctx = { user: { id: "usr-test-src", name: "Test Sourcing", role: "sourcing" }, at: AT };
const SG_PO = "po-sg-000001";
const IN_PO = "po-in-000218"; // sent, INR, ₹2,85,600.00; the tests give it "10% advance" terms
const ALL = { pageSize: 1000 };
const advances = async () => (await advanceRepo.list(ALL)).items;
const advanceJournals = async () => (await journalRepo.list(ALL)).items.filter((j) => j.source !== "manual" && j.source.type === "supplier-advance");
const record = (amount: number, paidOn = localToday(), poId = SG_PO, ctx = finance) => recordAdvance({ poId, amount, paidOn }, ctx);
const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localToday(d);
};

/** E9.4: a book closes only after its opening journal is posted. */
const openBooks = async () => {
  for (const companyId of ["co-in", "co-sg"]) {
    const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
    if (!r.ok) throw new Error(r.error);
  }
};
const closeNovember = async (companyId: string) => {
  await postNewEvents(finance);
  const c = await closePeriod(`${companyId}-2026-08`, finance);
  if (!c.ok) throw new Error(c.error);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  await openBooks();
  await poRepo.update(IN_PO, { paymentTerms: "10% advance" });
});
afterEach(() => vi.useRealTimers());

describe("saving an advance (AC4)", () => {
  it("dated today by localToday() is saved; dated tomorrow is refused and nothing is saved", async () => {
    expect(await record(10, tomorrow())).toEqual({ ok: false, error: "The payment date cannot be after today." });
    expect(await advances()).toHaveLength(0);
    expect((await record(10, localToday())).ok).toBe(true);
  });

  it("sourcing is refused before any other rule, and nothing is saved or pending", async () => {
    expect(await record(999999, tomorrow(), "po-sg-000008", sourcing)).toEqual({ ok: false, error: "Only finance or the founder can record an advance." });
    expect(await advances()).toHaveLength(0);
    expect(pendingPostings(await loadPostingData()).drafts.some((d) => d.source.type === "supplier-advance")).toBe(false);
  });

  it("a cancelled order with advance terms is refused with the status sentence", async () => {
    expect(await record(10, localToday(), "po-sg-000008")).toEqual({ ok: false, error: "PO-SG-000008 is cancelled; an advance is paid only on an order that is out with the supplier." });
    expect(await advances()).toHaveLength(0);
  });

  it("two advances add up to the due, and a third of one cent is refused", async () => {
    expect((await record(3000)).ok).toBe(true);
    expect((await record(2044.5)).ok).toBe(true);
    expect(await record(0.01)).toEqual({ ok: false, error: "PO-SG-000001 has €5,044.50 of advance in its terms and €5,044.50 paid; €0.01 is more than the €0.00 left." });
    expect((await advances()).map((a) => a.number).sort()).toEqual(["ADV-000001", "ADV-000002"]);
  });

  it("two calls at once that together pass the due: the second sees the first and is refused", async () => {
    const [a, b] = await Promise.all([record(3000), record(3000)]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: "PO-SG-000001 has €5,044.50 of advance in its terms and €3,000.00 paid; €3,000.00 is more than the €2,044.50 left." });
    expect(await advances()).toHaveLength(1);
  });

  it("saving writes no journal; a double save gives two numbers and two separate journals after the run", async () => {
    const [a, b] = await Promise.all([record(100), record(200)]);
    if (!a.ok || !b.ok) throw new Error("expected both to save");
    expect(a.advance.number).not.toBe(b.advance.number);
    expect(await advanceJournals()).toHaveLength(0);
    await postNewEvents(finance);
    const js = await advanceJournals();
    expect(js.map((j) => j.source !== "manual" && j.source.key).sort()).toEqual([`supplier-advance:${a.advance.id}`, `supplier-advance:${b.advance.id}`].sort());
    expect(new Set(js.map((j) => j.number)).size).toBe(2);
  });
});

describe("the runner source (rulings 2, 3, 3a)", () => {
  it("an INR advance on an Indian order posts once in co-sg: Dr 2000 (fx INR) / Cr 1100 at the paid-on rate", async () => {
    const r = await record(6240, "2026-11-20", IN_PO);
    if (!r.ok) throw new Error(r.error);
    expect(r.advance).toMatchObject({ currency: "INR", supplierId: "sup-kavya" });
    await postNewEvents(finance);
    await postNewEvents(finance);
    const js = await advanceJournals();
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ companyId: "co-sg", date: "2026-11-20", source: { type: "supplier-advance", id: r.advance.id, key: `supplier-advance:${r.advance.id}` } });
    expect(js[0]!.lines.map((l) => [l.account, l.debit, l.credit, l.fx])).toEqual([
      ["2000", 10000, 0, { currency: "INR", amount: 624000 }], // ₹6,240 at SGD→INR 62.4 (1 Nov) = S$100.00
      ["1100", 0, 10000, undefined],
    ]);
  });

  it("an Indian advance is untouched by a closed co-in month: it still posts in co-sg", async () => {
    await closeNovember("co-in");
    await record(6240, "2026-11-20", IN_PO);
    const run = await postNewEvents(finance);
    expect(run.exceptions.filter((e) => e.sourceType === "supplier-advance")).toEqual([]);
    expect(await advanceJournals()).toHaveLength(1);
  });

  it("in a closed co-sg month it is the standard exception, with company co-sg, its date and the order list link", async () => {
    await closeNovember("co-sg");
    const r = await record(6240, "2026-11-20", IN_PO);
    if (!r.ok) throw new Error(r.error);
    const pending = pendingPostings(await loadPostingData());
    expect(pending.exceptions.find((e) => e.sourceType === "supplier-advance")).toMatchObject({
      sourceId: r.advance.id,
      label: `Advance ${r.advance.number}`,
      companyId: "co-sg",
      date: "2026-11-20",
      href: "/buying/purchase-orders",
      reason: expect.stringMatching(/co-sg-2026-08 is closed/),
    });
    await postNewEvents(finance);
    expect(await advanceJournals()).toHaveLength(0);
  });

  it("a missing rate is an exception with the rate to add, and nothing posts", async () => {
    await record(100);
    const data = await loadPostingData();
    const pending = pendingPostings({ ...data, rates: [] });
    expect(pending.exceptions.find((e) => e.sourceType === "supplier-advance")).toMatchObject({ companyId: "co-sg", date: localToday(), reason: `Add the EUR→SGD rate for ${localToday()}` });
    expect(pending.drafts.some((d) => d.source.type === "supplier-advance")).toBe(false);
  });
});
