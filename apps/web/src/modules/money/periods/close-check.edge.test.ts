import { reverseJournal, type Journal } from "@enzi/domain/finance/journal";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { ledgerRepo } from "../../stock/ledger/data";
import { journalRepo, periodRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { loadPostingData, postNewEvents } from "../posting";
import { closeCheck, closePeriod } from "./data";

// E9.4 edges (R3.2-R3.4, AC 3-4 and the orchestrator ruling): the opening fact per book, reversals, closing and the shrinkage source.
const AT = "2026-12-14T04:30:00.000Z"; // 10:00 on 14 Dec in Kolkata: November has ended, December has not
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const IN_NOV = "co-in-2026-08";
const IN_DEC = "co-in-2026-09";
const OPENING = "The opening balances are not posted yet.";
const balanced: OpeningRow[] = [
  { account: "1100", debit: "1000", credit: "" },
  { account: "3000", debit: "", credit: "1000" },
];

const open = async (companyId: string) => {
  const r = await postOpening(companyId, balanced, finance);
  if (!r.ok) throw new Error(r.error);
  return r.number;
};
const openingRow = async (periodId: string) => (await closeCheck(periodId)).items.find((i) => i.key === "opening");
const journalNo = async (number: string): Promise<Journal> => (await journalRepo.list({ pageSize: 10_000 })).items.find((j) => j.number === number)!;
const reverse = async (number: string) => {
  const all = (await journalRepo.list({ pageSize: 10_000 })).items;
  const made = reverseJournal(await journalNo(number), "2026-11-02", "usr-farah", "Wrong figures", all, AT);
  if (!made.ok) throw new Error(made.error);
  const r = await postJournals([made.patch.journal], finance);
  if (!r.ok) throw new Error(r.refusals.map((x) => x.error).join(" "));
};
const postAll = async () => {
  const r = await postNewEvents(finance);
  expect(r.refusal).toBeUndefined();
};
const status = async (id: string) => (await periodRepo.list({ pageSize: 1000 })).items.find((p) => p.id === id)!.status;
/** Appends one stock adjustment for co-in dated 20 Nov, copied from a seeded sale movement. */
const adjustInNovember = async (refId: string) => {
  const sale = (await loadPostingData()).movements.find((m) => m.kind === "sale" && m.refType === "pos-sale" && m.ownerId === "co-in")!;
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = sale;
  await ledgerRepo.append([{ ...rest, kind: "adjustment", refType: "adjustment", refId, qty: 2, at: "2026-11-20T04:30:00.000Z" }]);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});

describe("R3.3 the opening fact is per book and ignores reversed openings", () => {
  it("the web check always passes the fact: seven rows, opening To do last, its sentence the last blocker", async () => {
    const check = await closeCheck(IN_NOV);
    expect(check.items).toHaveLength(7);
    expect(check.items.at(-1)).toEqual({ key: "opening", label: "Opening balances are posted", done: false, problems: [OPENING] });
    expect(check.blockers.at(-1)).toBe(OPENING);
    expect(check.blockers).toEqual(check.items.flatMap((i) => i.problems));
  });

  it("every month of a book without opening balances shows the row To do (FQ6); one opening makes both months Done", async () => {
    expect((await openingRow(IN_NOV))!.done).toBe(false);
    expect((await openingRow(IN_DEC))!.done).toBe(false);
    await open("co-in");
    expect((await openingRow(IN_NOV))!.done).toBe(true);
    expect((await openingRow(IN_DEC))!.done).toBe(true);
  });

  it("an opening journal in the other book does not count", async () => {
    await open("co-sg");
    expect((await openingRow("co-sg-2026-08"))!.done).toBe(true);
    expect(await openingRow(IN_NOV)).toMatchObject({ done: false, problems: [OPENING] });
  });

  it("a reversed opening does not count: the sentence comes back as a blocker", async () => {
    const number = await open("co-in");
    expect((await closeCheck(IN_NOV)).blockers).not.toContain(OPENING);
    await reverse(number);
    expect((await closeCheck(IN_NOV)).blockers).toContain(OPENING);
  });

  it("a reversed, then re-posted opening counts", async () => {
    const first = await open("co-in");
    await reverse(first);
    expect((await openingRow(IN_NOV))!.done).toBe(false);
    const second = await open("co-in");
    expect(second).not.toBe(first);
    expect((await openingRow(IN_NOV))!.done).toBe(true);
  });
});

describe("R3.4 closePeriod re-checks the opening row", () => {
  it("with everything posted, closing refuses with only the opening sentence, then closes after the opening posts", async () => {
    await postAll();
    expect(await closePeriod(IN_NOV, finance)).toEqual({ ok: false, error: OPENING });
    expect(await status(IN_NOV)).toBe("open");
    await open("co-in");
    expect(await closePeriod(IN_NOV, finance)).toEqual({ ok: true });
    expect(await status(IN_NOV)).toBe("closed");
  });

  it("the refusal lists the opening sentence after the other blockers", async () => {
    const r = await closePeriod(IN_NOV, finance);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.endsWith(OPENING)).toBe(true);
    expect(r.error).toMatch(/source events? (is|are) not posted yet\./);
  });

  it("a reversed opening makes closing refuse again", async () => {
    await postAll();
    await reverse(await open("co-in"));
    expect(await closePeriod(IN_NOV, finance)).toEqual({ ok: false, error: OPENING });
  });

  it("a double click after posting the opening closes once: one success, one 'already closed', one write", async () => {
    await postAll();
    await open("co-in");
    const update = vi.spyOn(periodRepo, "update");
    try {
      const results = await Promise.all([closePeriod(IN_NOV, finance), closePeriod(IN_NOV, founder)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: `${IN_NOV} is already closed.` }]);
      expect(update).toHaveBeenCalledTimes(1);
    } finally {
      update.mockRestore();
    }
  });

  it("a closed period still reports its seven rows, all Done", async () => {
    await postAll();
    await open("co-in");
    await closePeriod(IN_NOV, finance);
    expect(await status(IN_NOV)).toBe("closed");
    const check = await closeCheck(IN_NOV);
    expect(check.items.map((i) => i.key)).toEqual(["order", "ended", "posted", "drafts", "exceptions", "settings", "opening"]);
    expect(check.items.every((i) => i.done)).toBe(true);
  });
});

describe("AC4 a shrinkage source counts in the posted row", () => {
  it("an unposted November adjustment makes posted To do with one event; posting it makes the row Done", async () => {
    await postAll();
    await open("co-in");
    expect((await closeCheck(IN_NOV)).items.find((i) => i.key === "posted")!.done).toBe(true);
    await adjustInNovember("adj-edge-1");
    const posted = (await closeCheck(IN_NOV)).items.find((i) => i.key === "posted")!;
    expect(posted).toMatchObject({ done: false, problems: ["1 source event is not posted yet."] });
    expect((await closePeriod(IN_NOV, finance)).ok).toBe(false);
    await postAll();
    expect((await closeCheck(IN_NOV)).items.find((i) => i.key === "posted")!.done).toBe(true);
    expect(await closePeriod(IN_NOV, finance)).toEqual({ ok: true });
  });
});
