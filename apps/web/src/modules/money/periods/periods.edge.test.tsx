import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Period } from "@enzi/domain/finance/calendar";
import { reverseJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { receiptRepo } from "../../buying/receipts/data";
import { sessionRepo } from "../../selling/till/data";
import { bookRepo, draftRepo, journalRepo, periodRepo, postJournals } from "../data";
import { postRevaluation } from "../fx/revaluation";
import { confirmMarkup } from "../intercompany/data";
import { postOpening } from "../opening/data";
import { goLiveOf, loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { CloseChecklistPage } from "./checklist-page";
import { closeCheck, closePeriod, reopenPeriod } from "./data";
import { Periods } from "./page";

const AT = "2026-12-14T04:30:00.000Z"; // 10:00 on 14 Dec in Kolkata: November has ended, December has not
const NOV = "co-sg-2026-08";
const DEC = "co-sg-2026-09";
const IN_NOV = "co-in-2026-08";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const auditor: Ctx = { user: { id: "usr-anil", name: "Anil", role: "auditor" }, at: AT };
const designer: Ctx = { user: { id: "usr-kabir", name: "Kabir", role: "designer" }, at: AT };
const switchedOff = (ctx: Ctx): Ctx => {
  const user = { ...ctx.user, status: "inactive" as const };
  return { user, at: AT };
};

const manual = (over: Partial<NewJournal> = {}): NewJournal => ({
  companyId: "co-sg",
  date: "2026-11-15",
  source: "manual",
  memo: "Cash",
  lines: [
    { account: "1100", debit: 5000, credit: 0 },
    { account: "3000", debit: 0, credit: 5000 },
  ],
  by: "usr-farah",
  at: AT,
  ...over,
});
const post = async (j: NewJournal): Promise<Journal> => {
  const r = await postJournals([j], finance);
  if (!r.ok) throw new Error(r.refusals.map((x) => x.error).join(" "));
  return r.posted[0]!;
};
const periods = async () => (await periodRepo.list({ pageSize: 1000 })).items;
const period = async (id: string): Promise<Period> => (await periods()).find((p) => p.id === id)!;
const postAll = async () => {
  const r = await postNewEvents(finance);
  expect(r.refusal).toBeUndefined();
};
const mustOk = async (p: Promise<{ ok: true } | { ok: false; error: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
/** E9.5: the close dialog became the checklist page at /money/periods/view?id=<id>. */
const openClose = async (id: string, userId = "usr-farah") => {
  as(userId, <CloseChecklistPage periodId={id} />);
};
const blockerList = () => screen.findByRole("list", { name: "Close checklist" });
const confirmAll = async (companyId: string) => {
  const book = (await bookRepo.list({ pageSize: 100 })).items.find((b) => b.companyId === companyId)!;
  await bookRepo.update(book.id, { settings: book.settings.map((s) => ({ ...s, status: "confirmed" as const })) });
};
/** Moves the seed's one till exception (co-in, 10 Dec) into November. */
const tillExceptionInNovember = () => sessionRepo.update("ses-seed-13", { openedAt: "2026-11-20T04:30:00.000Z", closedAt: "2026-11-20T15:30:00.000Z" });

/** E9.4: a book closes only after its opening journal is posted; both books get a balanced one so each test still checks only its own rule. */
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

describe("AC1 periods per book × FY 2026-27 on screen; roles × Checklist / Reopen", () => {
  const cases: [string, number, number][] = [
    ["usr-sujith", 10, 14], // founder: Checklist on every open month, Reopen on every closed one
    ["usr-farah", 10, 0], // finance closes, never reopens
    ["usr-anil", 0, 0], // auditor reads only
    ["usr-kabir", 0, 0], // designer
  ];
  it.each(cases)("%s sees %i Checklist links and %i Reopen buttons, and both books' 12 months", async (userId, close, reopen) => {
    as(userId, <Periods />);
    // The 1 s findBy default was the developer's 8th failure: under load this first list render can take longer (seen at 1175 ms).
    await screen.findByText("co-in-2026-12", {}, { timeout: 5_000 });
    expect(screen.getAllByRole("table")).toHaveLength(2);
    for (const book of ["co-sg", "co-in"]) for (let m = 1; m <= 12; m++) expect(screen.getByText(`${book}-2026-${String(m).padStart(2, "0")}`)).toBeInTheDocument();
    expect(screen.queryAllByRole("link", { name: "Checklist" })).toHaveLength(close);
    expect(screen.queryAllByRole("button", { name: "Close" })).toHaveLength(0); // E9.5: no Close button on the list any more
    expect(screen.queryAllByRole("button", { name: "Reopen" })).toHaveLength(reopen);
  });

  it("shows only FY 2026 periods and the reopen history with both entries after reopen, close, reopen", async () => {
    await postAll();
    await mustOk(closePeriod(NOV, finance));
    await mustOk(reopenPeriod(NOV, "Late bill", founder));
    await mustOk(closePeriod(NOV, finance));
    await mustOk(reopenPeriod(NOV, "Freight credit", founder));
    as("usr-anil", <Periods />);
    const row = (await screen.findByText(NOV)).closest("tr")!;
    expect(within(row).getByText(/Late bill/)).toBeInTheDocument();
    expect(within(row).getByText(/Freight credit/)).toBeInTheDocument();
    expect(within(row).getByText("Open")).toBeInTheDocument();
  });
});

describe("AC2 close blockers in plain words with links; Close disabled while any remain", () => {
  it("November on the seed: blocked by the exact count of unposted source events, linking to /money", async () => {
    const pending = pendingPostings(await loadPostingData()).drafts.filter((d) => d.companyId === "co-sg" && d.date >= "2026-11-01" && d.date <= "2026-11-30").length;
    expect(pending).toBeGreaterThan(1);
    await openClose(NOV);
    const list = await blockerList();
    const item = within(list).getByText(new RegExp(`^${pending} source events are not posted yet`)).closest("li")!;
    expect(within(item).getByRole("link", { name: "Money overview" })).toHaveAttribute("href", "/money");
    expect(within(list).queryByText(/has not ended/)).toBeNull();
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
  });

  it("after posting new events November has nothing blocking, and Close writes closed by the session user at now", async () => {
    await postAll();
    await openClose(NOV);
    expect(await screen.findByText("Nothing stops this period from closing.")).toBeInTheDocument();
    const go = screen.getByRole("button", { name: "Close period" });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(async () => expect((await period(NOV)).status).toBe("closed"));
    expect(await period(NOV)).toMatchObject({ closedBy: "usr-farah", closedAt: AT });
  });

  it("'has not ended' is local time: 30 Nov 23:59 Kolkata blocks, 1 Dec 00:00 Kolkata does not", async () => {
    await postAll();
    vi.setSystemTime(new Date("2026-11-30T18:29:00.000Z"));
    expect((await closeCheck(NOV)).blockers).toEqual([`${NOV} has not ended; it ends on 2026-11-30.`]);
    vi.setSystemTime(new Date("2026-11-30T18:30:00.000Z"));
    expect((await closeCheck(NOV)).blockers).toEqual([]);
  });

  it("a draft manual journal dated in November blocks, linking to /money/journals; one in the other book or in December does not", async () => {
    await postAll();
    const draft = { memo: "Draft", lines: manual().lines, by: "usr-farah" };
    await draftRepo.create({ ...draft, companyId: "co-in", date: "2026-11-15" });
    await draftRepo.create({ ...draft, companyId: "co-sg", date: "2026-12-01" });
    expect((await closeCheck(NOV)).blockers).toEqual([]);
    await draftRepo.create({ ...draft, companyId: "co-sg", date: "2026-11-30" });
    await openClose(NOV);
    const item = within(await blockerList()).getByText(/^1 draft journal is still unposted/).closest("li")!;
    expect(within(item).getByRole("link", { name: "Journals" })).toHaveAttribute("href", "/money/journals");
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
    expect((await closePeriod(NOV, finance)).ok).toBe(false);
    expect((await period(NOV)).status).toBe("open");
  });

  it("an exception dated in November blocks and links to its source; in December it does not block November", async () => {
    await postAll();
    expect((await closeCheck(IN_NOV)).blockers).toEqual([]); // the seed exception is dated 10 Dec
    await tillExceptionInNovember();
    const check = await closeCheck(IN_NOV);
    expect(check.blockers).toEqual(["1 posting exception is still open."]);
    expect(check.exceptions).toEqual([expect.objectContaining({ sourceId: "ses-seed-13", companyId: "co-in", date: "2026-11-20" })]);
    expect((await closeCheck(NOV)).blockers).toEqual([]); // the other book is not affected
    await openClose(IN_NOV);
    const list = await blockerList();
    expect(within(list).getByRole("link", { name: "Till close ses-seed-13" })).toHaveAttribute("href", "/selling/till-sessions/view?id=ses-seed-13");
    expect(within(list).getByText(/cash is below the float/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
  });

  it("a placeholder journal in November blocks while a setting is a placeholder, linking to /money/books, and stops once confirmed", async () => {
    await postAll();
    await post(manual({ placeholder: true, date: "2026-12-02" }));
    expect((await closeCheck(NOV)).blockers).toEqual([]); // December placeholder does not block November
    await post(manual({ placeholder: true }));
    await openClose(NOV);
    const item = within(await blockerList()).getByText(/^1 journal uses a setting the adviser has not confirmed/).closest("li")!;
    expect(within(item).getByRole("link", { name: "Books" })).toHaveAttribute("href", "/money/books");
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
    await confirmAll("co-in");
    expect((await closeCheck(NOV)).blockers).toHaveLength(1); // the other book's settings do not count
    await confirmAll("co-sg");
    expect((await closeCheck(NOV)).blockers).toEqual([]);
    await mustOk(closePeriod(NOV, finance));
  });

  it("closing December while November is open is refused naming November; once November closes, December closes", async () => {
    // S6.19: the seeded customs transfer posts a placeholder journal in December; confirm the markup so only the order rule speaks.
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    await postAll();
    vi.setSystemTime(new Date("2027-01-05T04:30:00.000Z"));
    const r = await closePeriod(DEC, finance);
    expect(r).toEqual({ ok: false, error: `Close ${NOV} first; it is still open. The foreign payables are not revalued yet.` });
    await mustOk(postRevaluation(DEC, finance)); // E24 R8: a Singapore month with foreign payables is revalued before it closes
    expect(await closePeriod(DEC, finance)).toEqual({ ok: false, error: `Close ${NOV} first; it is still open.` });
    expect((await period(DEC)).status).toBe("open");
    await mustOk(closePeriod(NOV, finance));
    await mustOk(closePeriod(DEC, finance));
    expect((await period(DEC)).status).toBe("closed");
  });

  it("a double click closes exactly once: one success, one 'already closed', one write", async () => {
    await postAll();
    const update = vi.spyOn(periodRepo, "update");
    try {
      const results = await Promise.all([closePeriod(NOV, finance), closePeriod(NOV, founder)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: `${NOV} is already closed.` }]);
      expect(update).toHaveBeenCalledTimes(1);
      expect(await period(NOV)).toMatchObject({ status: "closed", closedBy: "usr-farah", closedAt: AT });
    } finally {
      update.mockRestore();
    }
  });

  it("roles: auditor, designer and a switched-off finance user cannot close; founder can", async () => {
    await postAll();
    for (const ctx of [auditor, designer, switchedOff(finance)]) {
      expect(await closePeriod(NOV, ctx)).toEqual({ ok: false, error: "Only finance or the founder can close a period." });
    }
    expect((await period(NOV)).status).toBe("open");
    await mustOk(closePeriod(NOV, founder));
    expect((await period(NOV)).closedBy).toBe("usr-sujith");
  });

  it("an unknown period is reported, not closed", async () => {
    expect((await closeCheck("co-sg-2099-01")).blockers).toEqual(["co-sg-2099-01 does not exist."]);
    expect(await closePeriod("co-sg-2099-01", finance)).toEqual({ ok: false, error: "co-sg-2099-01 does not exist." });
  });
});

describe("AC3 reopen: founder only, needs a reason, refused when a later period is closed, writes history", () => {
  beforeEach(async () => {
    await postAll();
    await mustOk(closePeriod(NOV, finance));
  });

  it("reopening November while December is closed is refused naming December (data and screen)", async () => {
    vi.setSystemTime(new Date("2027-01-05T04:30:00.000Z"));
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance)); // S6.19: clears the customs placeholder blocker on December
    await mustOk(postRevaluation(DEC, finance)); // E24 R8: a Singapore month with foreign payables is revalued before it closes
    await mustOk(closePeriod(DEC, finance));
    expect(await reopenPeriod(NOV, "Late bill", founder)).toEqual({ ok: false, error: `${DEC} is closed after it; reopen that one first.` });
    as("usr-sujith", <Periods />);
    const row = (await screen.findByText(NOV)).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Late bill" } });
    fireEvent.click(screen.getByRole("button", { name: "Reopen period" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`${DEC} is closed after it; reopen that one first.`);
    expect((await period(NOV)).status).toBe("closed");
  });

  it.each(["", " ", "\n\t  "])("a blank or whitespace reason %j is refused and nothing changes", async (reason) => {
    expect(await reopenPeriod(NOV, reason, founder)).toEqual({ ok: false, error: "Say why the period is being reopened." });
    expect(await period(NOV)).toMatchObject({ status: "closed", reopens: [] });
  });

  it("the screen keeps Reopen period disabled for a whitespace reason", async () => {
    as("usr-sujith", <Periods />);
    const row = (await screen.findByText(NOV)).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Reopen period" })).toBeDisabled();
  });

  it("finance, auditor and a switched-off founder cannot reopen", async () => {
    for (const ctx of [finance, auditor, switchedOff(founder)]) {
      expect(await reopenPeriod(NOV, "Fix", ctx)).toEqual({ ok: false, error: "Only the founder can reopen a period." });
    }
    expect((await period(NOV)).status).toBe("closed");
  });

  it("an open period cannot be reopened", async () => {
    expect(await reopenPeriod(DEC, "Fix", founder)).toEqual({ ok: false, error: `${DEC} is not closed.` });
  });

  it("reopen clears closed by/at and writes a trimmed history line; close again then reopen keeps both entries in order", async () => {
    await mustOk(reopenPeriod(NOV, "  Late bill  ", founder));
    const once = await period(NOV);
    expect(once.status).toBe("open");
    expect(once.closedBy).toBeUndefined();
    expect(once.closedAt).toBeUndefined();
    expect(once.reopens).toEqual([{ by: "usr-sujith", at: AT, reason: "Late bill" }]);
    const later = "2026-12-15T04:30:00.000Z";
    await mustOk(closePeriod(NOV, { ...finance, at: later }));
    expect(await period(NOV)).toMatchObject({ status: "closed", closedBy: "usr-farah", closedAt: later });
    await mustOk(reopenPeriod(NOV, "Freight credit", { ...founder, at: later }));
    expect((await period(NOV)).reopens).toEqual([
      { by: "usr-sujith", at: AT, reason: "Late bill" },
      { by: "usr-sujith", at: later, reason: "Freight credit" },
    ]);
  });
});

describe("AC4 after close, a manual post or reversal dated in the period is refused naming it", () => {
  it("a manual journal dated 2026-11-15 is refused naming co-sg-2026-08; 2026-12-01 posts", async () => {
    await postAll();
    await mustOk(closePeriod(NOV, finance));
    const r = await postJournals([manual()], finance);
    expect(r).toEqual({ ok: false, refusals: [{ index: 0, error: `${NOV} is closed; nothing can be posted on 2026-11-15.` }] });
    expect((await post(manual({ date: "2026-12-01" }))).periodId).toBe(DEC);
  });

  it("a reversal of a November journal dated in November is refused (30 Nov too); dated 1 Dec it posts", async () => {
    await postAll();
    const original = await post(manual({ date: "2026-11-10" }));
    await mustOk(closePeriod(NOV, finance));
    const all = (await journalRepo.list({ pageSize: 10_000 })).items;
    for (const date of ["2026-11-20", "2026-11-30"]) {
      const made = reverseJournal(original, date, "usr-farah", "Wrong", all, AT);
      if (!made.ok) throw new Error(made.error);
      const r = await postJournals([made.patch.journal], finance);
      expect(r).toEqual({ ok: false, refusals: [{ index: 0, error: `${NOV} is closed; nothing can be posted on ${date}.` }] });
    }
    const made = reverseJournal(original, "2026-12-01", "usr-farah", "Wrong", all, AT);
    if (!made.ok) throw new Error(made.error);
    expect((await post(made.patch.journal)).reversalOf).toBe(original.number);
  });

  it("the posting runner turns a late November event after close into an exception; go-live stays 1 Nov", async () => {
    await postAll();
    await mustOk(closePeriod(IN_NOV, finance));
    const before = pendingPostings(await loadPostingData());
    const { id: _id, createdAt: _c, updatedAt: _u, ...base } = (await receiptRepo.list({ pageSize: 10_000 })).items.find((r) => r.id === "rcp-000002")!;
    await receiptRepo.createWithId("rcp-edge-late", { ...base, number: "GRN-EDGE-LATE", receivedOn: "2026-11-29" });
    const data = await loadPostingData();
    expect(goLiveOf(data.periods, "co-in", data.journals)).toBe("2026-11-01");
    const after = pendingPostings(data);
    expect(after.earlier?.["co-in"]).toBe(before.earlier?.["co-in"]);
    expect(after.drafts.some((d) => d.source.id === "rcp-edge-late")).toBe(false);
    const late = after.exceptions.find((e) => e.sourceId === "rcp-edge-late");
    expect(late).toMatchObject({ companyId: "co-in", reason: expect.stringMatching(new RegExp(`${IN_NOV} is closed`)) });
    const run = await postNewEvents(finance);
    expect(run.posted).toBe(0);
    expect(run.exceptions.some((e) => e.sourceId === "rcp-edge-late")).toBe(true);
    expect((await journalRepo.list({ pageSize: 10_000 })).items.some((j) => j.source !== "manual" && j.source.id === "rcp-edge-late")).toBe(false);
  });
});

// S6.24 round 2 edges (AC b): "Closed by" and "Reopened" show display names, with the id as the fallback.
describe("S6.24 names on the periods screen", () => {
  const rowOf = async (id: string) => (await screen.findByText(id)).closest("tr")!;

  it("a close and a reopen done in the app show Farah Khan and Sujith, never their ids", async () => {
    await postNewEvents(finance);
    await mustOk(closePeriod(NOV, finance));
    as("usr-anil", <Periods />);
    expect(within(await rowOf(NOV)).getByText(/^Farah Khan, /)).toBeInTheDocument();
    expect(within(await rowOf(NOV)).queryByText(/usr-farah/)).toBeNull();
  });

  it("after a reopen the row is open: no Closed by, and the history names the founder", async () => {
    await postNewEvents(finance);
    await mustOk(closePeriod(NOV, finance));
    await mustOk(reopenPeriod(NOV, "Freight credit", founder));
    as("usr-anil", <Periods />);
    const row = await rowOf(NOV);
    expect(within(row).getByText(/^Sujith, .*: Freight credit$/)).toBeInTheDocument();
    expect(within(row).queryByText(/Farah Khan, /)).toBeNull();
    expect(within(row).queryByText(/usr-/)).toBeNull();
  });

  it("several reopens mix known names and unknown ids, each on its own line, in order", async () => {
    const closed = (await periods()).find((p) => p.status === "closed" && p.companyId === "co-sg")!;
    await periodRepo.update(closed.id, {
      reopens: [
        { by: "usr-sujith", at: "2026-10-01T04:30:00.000Z", reason: "First" },
        { by: "usr-left-company", at: "2026-10-02T04:30:00.000Z", reason: "Second" },
      ],
    });
    as("usr-anil", <Periods />);
    const items = within(await rowOf(closed.id)).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatch(/^Sujith, .*: First$/);
    expect(items[1]).toMatch(/^usr-left-company, .*: Second$/);
  });

  it("an empty closedBy on a closed period shows nothing rather than a stray comma", async () => {
    const closed = (await periods()).find((p) => p.status === "closed" && p.companyId === "co-in")!;
    await periodRepo.update(closed.id, { closedBy: "" });
    as("usr-anil", <Periods />);
    const row = await rowOf(closed.id);
    expect(within(row).queryByText(/^, /)).toBeNull();
    expect(within(row).getByText("Closed")).toBeInTheDocument();
  });

  it("the seed's closed months name Farah Khan, the same for every role that can open the screen", async () => {
    for (const user of ["usr-sujith", "usr-farah", "usr-anil"]) {
      const view = as(user, <Periods />);
      expect((await within(await rowOf("co-sg-2026-07")).findAllByText(/^Farah Khan, /)).length).toBe(1);
      view.unmount();
    }
  });
});
