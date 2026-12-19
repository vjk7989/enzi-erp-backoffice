import type { Ctx } from "@enzi/domain/procurement/requisition";

import { returnRepo } from "../buying/returns/data";
import { journalRepo } from "./data";
import { postOpening } from "./opening/data";
import { closePeriod } from "./periods/data";
import { loadPostingData, pendingPostings, postNewEvents } from "./posting";

// E13.2 edge tests (AC4, ADR-178, ruling 3): a credited CNR posts once through the runner, on the credit note date; a closed month gives an exception.

const AT = "2026-12-14T04:30:00.000Z"; // 14 Dec in Kolkata: November has ended
const IN_NOV = "co-in-2026-08";
const finance: Ctx = { user: { id: "usr-farah", name: "Finance One", role: "finance" }, at: AT };

/** E9.4: a book closes only after its opening journal is posted. */
const openBooks = async () => {
  for (const companyId of ["co-in", "co-sg"]) {
    const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
    if (!r.ok) throw new Error(r.error);
  }
};
const credit = (date: string) => returnRepo.update("ret-cnr-1", { supplierCredit: { ref: "PC-CN-0077", date, amount: 991.2 } });
const cnrJournals = async () => (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.source !== "manual" && j.source.id === "ret-cnr-1");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  await openBooks();
});
afterEach(() => vi.useRealTimers());

describe("runner and a credited credit note request", () => {
  it("an uncredited seed CNR never posts across a full run", async () => {
    const r = await postNewEvents(finance);
    expect(r.refusal).toBeUndefined();
    expect(await cnrJournals()).toEqual([]);
    expect(pendingPostings(await loadPostingData()).exceptions.some((e) => e.sourceId === "ret-cnr-1")).toBe(false);
  });

  it("credited on 2026-12-10, it posts the IN and SG journals once across two runs, dated the credit note date", async () => {
    await credit("2026-12-10");
    expect((await postNewEvents(finance)).refusal).toBeUndefined();
    const first = await cnrJournals();
    expect(first.map((j) => (j.source === "manual" ? "" : j.source.key)).sort()).toEqual(["debit-note:ret-cnr-1:in", "debit-note:ret-cnr-1:sg"]);
    expect(first.every((j) => j.date === "2026-12-10")).toBe(true);
    await postNewEvents(finance);
    expect(await cnrJournals()).toHaveLength(2);
    expect(pendingPostings(await loadPostingData()).drafts.some((d) => d.source.id === "ret-cnr-1")).toBe(false);
  });

  it("credited with a date in a closed November becomes an exception and posts nothing", async () => {
    expect((await postNewEvents(finance)).refusal).toBeUndefined();
    const closed = await closePeriod(IN_NOV, finance);
    if (!closed.ok) throw new Error(closed.error);
    await credit("2026-11-25");
    const pending = pendingPostings(await loadPostingData());
    expect(pending.drafts.some((d) => d.source.id === "ret-cnr-1")).toBe(false);
    expect(pending.exceptions.find((e) => e.sourceId === "ret-cnr-1")).toMatchObject({ sourceType: "debit-note", date: "2026-11-25", reason: expect.stringMatching(new RegExp(`${IN_NOV} is closed`)) });
    const run = await postNewEvents(finance);
    expect(run.exceptions.some((e) => e.sourceId === "ret-cnr-1")).toBe(true);
    expect(await cnrJournals()).toEqual([]);
  });
});
