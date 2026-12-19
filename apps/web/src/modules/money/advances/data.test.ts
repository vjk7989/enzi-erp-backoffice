import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo } from "../data";
import { postOpening } from "../opening/data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { closePeriod, reopenPeriod } from "../periods/data";
import { advanceRepo, recordAdvance } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const sourcing: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: AT };
const PO = "po-sg-000001";
const ALL = { pageSize: 1000 };
const advances = async () => (await advanceRepo.list(ALL)).items;
const journals = async () => (await journalRepo.list(ALL)).items;

const openBooks = async () => {
  for (const companyId of ["co-in", "co-sg"]) {
    const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
    if (!r.ok) throw new Error(r.error);
  }
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  await openBooks();
});
afterEach(() => vi.useRealTimers());

const advanceJournals = async () => (await journals()).filter((j) => j.source !== "manual" && j.source.type === "supplier-advance");
const record = (amount: number, paidOn = "2026-12-19", ctx = finance) => recordAdvance({ poId: PO, amount, paidOn }, ctx);

describe("recordAdvance", () => {
  it("saves ADV-000001 and posts nothing", async () => {
    const r = await record(5044.5);
    if (!r.ok) throw new Error(r.error);
    expect(r.advance).toMatchObject({ number: "ADV-000001", poId: PO, supplierId: "sup-valbiella", currency: "EUR", amount: 5044.5, status: "open" });
    expect(await advances()).toHaveLength(1);
    expect(await advanceJournals()).toHaveLength(0);
  });

  it("a second advance that is too big is refused and saves nothing", async () => {
    await record(5000);
    expect(await record(100)).toEqual({ ok: false, error: "PO-SG-000001 has €5,044.50 of advance in its terms and €5,000.00 paid; €100.00 is more than the €44.50 left." });
    expect(await advances()).toHaveLength(1);
  });

  it("a double call gives two numbers", async () => {
    const [a, b] = await Promise.all([record(100), record(100)]);
    if (!a.ok || !b.ok) throw new Error("expected both to save");
    expect([a.advance.number, b.advance.number].sort()).toEqual(["ADV-000001", "ADV-000002"]);
  });

  it("a sourcing user is refused and nothing is saved", async () => {
    expect(await record(100, "2026-12-19", sourcing)).toEqual({ ok: false, error: "Only finance or the founder can record an advance." });
    expect(await advances()).toHaveLength(0);
  });

  it("an order with no advance in its terms, and an unknown order, are refused", async () => {
    expect(await recordAdvance({ poId: "po-in-000210", amount: 10, paidOn: "2026-12-19" }, finance)).toEqual({ ok: false, error: "PO-IN-000210 has no advance in its terms (Net 30 days)." });
    expect(await recordAdvance({ poId: "nope", amount: 10, paidOn: "2026-12-19" }, finance)).toEqual({ ok: false, error: "We can't find that order." });
  });
});

describe("the posting runner and advances", () => {
  it("posts an advance exactly once across two runs: Dr 2000 / Cr 1100 in the SG book", async () => {
    await record(5044.5);
    expect(pendingPostings(await loadPostingData()).drafts.some((d) => d.source.key === "supplier-advance:adv-000001")).toBe(true);
    await postNewEvents(finance);
    await postNewEvents(finance);
    const js = await advanceJournals();
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ companyId: "co-sg", date: "2026-12-19", source: { key: "supplier-advance:adv-000001" } });
    expect(js[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2000", 726408, 0], ["1100", 0, 726408]]);
    const pending = pendingPostings(await loadPostingData());
    expect(pending.exceptions.some((e) => e.sourceType === "supplier-advance")).toBe(false);
  });

  it("one dated in a closed month becomes an exception and posts nothing", async () => {
    await postNewEvents(finance);
    const c = await closePeriod("co-sg-2026-08", finance);
    if (!c.ok) throw new Error(c.error);
    await record(1000, "2026-11-20");
    const run = await postNewEvents(finance);
    expect(run.exceptions.find((e) => e.sourceType === "supplier-advance")).toMatchObject({ sourceId: "adv-000001", companyId: "co-sg", reason: expect.stringMatching(/co-sg-2026-08 is closed/) });
    expect(await advanceJournals()).toHaveLength(0);
  });

  it("after the period reopens, it posts", async () => {
    await postNewEvents(finance);
    await closePeriod("co-sg-2026-08", finance);
    await record(1000, "2026-11-20");
    await postNewEvents(finance);
    const r = await reopenPeriod("co-sg-2026-08", "Late advance", founder);
    if (!r.ok) throw new Error(r.error);
    await postNewEvents(finance);
    const js = await advanceJournals();
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ date: "2026-11-20" });
  });
});
