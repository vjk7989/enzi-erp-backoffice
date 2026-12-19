import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { fxRepo } from "../../buying/masters";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo } from "../data";
import { postOpening } from "../opening/data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { closePeriod } from "../periods/data";
import { advanceRepo, recordAdvance } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const sourcing: Ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" }, at: AT };
const PO = "po-sg-000001";
const ALL = { pageSize: 1000 };
const rates = async () => (await fxRepo.list(ALL)).items;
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

describe("recordAdvance", () => {
  it("posts once, then saves ADV-000001 with its journal number", async () => {
    const r = await recordAdvance({ poId: PO, amount: 5044.5, paidOn: "2026-12-19" }, await rates(), finance);
    if (!r.ok) throw new Error(r.error);
    expect(r.advance).toMatchObject({ number: "ADV-000001", poId: PO, supplierId: "sup-valbiella", currency: "EUR", amount: 5044.5, status: "open", journalNumber: r.journalNumber });
    const j = (await journals()).find((x) => x.source !== "manual" && x.source.type === "supplier-advance")!;
    expect(j.number).toBe(r.journalNumber);
    expect(j.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2000", 726408, 0], ["1100", 0, 726408]]);
    expect(await advances()).toHaveLength(1);
  });

  it("a second advance on the same order that is too big is refused and saves nothing", async () => {
    await recordAdvance({ poId: PO, amount: 5000, paidOn: "2026-12-19" }, await rates(), finance);
    const r = await recordAdvance({ poId: PO, amount: 100, paidOn: "2026-12-19" }, await rates(), finance);
    expect(r).toEqual({ ok: false, error: "PO-SG-000001 has €5,044.50 of advance in its terms and €5,000.00 paid; €100.00 is more than the €44.50 left." });
    expect(await advances()).toHaveLength(1);
  });

  it("a double call gives two numbers and two different journals", async () => {
    const rs = await rates();
    const [a, b] = await Promise.all([
      recordAdvance({ poId: PO, amount: 100, paidOn: "2026-12-19" }, rs, finance),
      recordAdvance({ poId: PO, amount: 100, paidOn: "2026-12-19" }, rs, finance),
    ]);
    if (!a.ok || !b.ok) throw new Error("expected both to save");
    expect([a.advance.number, b.advance.number].sort()).toEqual(["ADV-000001", "ADV-000002"]);
    expect(a.journalNumber).not.toBe(b.journalNumber);
  });

  it("a sourcing user is refused and nothing is saved or posted", async () => {
    const before = (await journals()).length;
    const r = await recordAdvance({ poId: PO, amount: 100, paidOn: "2026-12-19" }, await rates(), sourcing);
    expect(r).toEqual({ ok: false, error: "Only finance or the founder can record an advance." });
    expect(await advances()).toHaveLength(0);
    expect((await journals()).length).toBe(before);
  });

  it("an order with no advance in its terms, and an unknown order, are refused", async () => {
    expect(await recordAdvance({ poId: "po-in-000210", amount: 10, paidOn: "2026-12-19" }, await rates(), finance)).toEqual({ ok: false, error: "PO-IN-000210 has no advance in its terms (Net 30 days)." });
    expect(await recordAdvance({ poId: "nope", amount: 10, paidOn: "2026-12-19" }, await rates(), finance)).toEqual({ ok: false, error: "We can't find that order." });
  });

  it("a missing rate saves nothing", async () => {
    const r = await recordAdvance({ poId: PO, amount: 100, paidOn: "2026-12-19" }, [], finance);
    expect(r).toEqual({ ok: false, error: "Add the EUR→SGD rate for 2026-12-19" });
    expect(await advances()).toHaveLength(0);
  });

  it("pendingPostings reports no exception for the journal", async () => {
    await recordAdvance({ poId: PO, amount: 5044.5, paidOn: "2026-12-19" }, await rates(), finance);
    const pending = pendingPostings(await loadPostingData());
    expect(pending.exceptions.some((e) => e.sourceType === "supplier-advance")).toBe(false);
    expect(pending.drafts.some((d) => d.source.type === "supplier-advance")).toBe(false);
  });

  it("paid on a closed month: saved without a journal", async () => {
    await postNewEvents(finance);
    const c = await closePeriod("co-sg-2026-08", finance);
    if (!c.ok) throw new Error(c.error);
    const before = (await journals()).length;
    const r = await recordAdvance({ poId: PO, amount: 1000, paidOn: "2026-11-20" }, await rates(), finance);
    if (!r.ok) throw new Error(r.error);
    expect(r.journalNumber).toBeUndefined();
    expect(r.advance.journalNumber).toBeUndefined();
    expect(await advances()).toHaveLength(1);
    expect((await journals()).length).toBe(before);
  });
});

