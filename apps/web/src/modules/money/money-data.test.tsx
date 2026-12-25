import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { bookProblem } from "@enzi/domain/finance/books";
import type { NewJournal } from "@enzi/domain/finance/journal";
import { sourceKey } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { BookDetail } from "./books/detail";
import { BookList } from "./books/list";
import { bookRepo, draftRepo, journalRepo, periodRepo, postJournals } from "./data";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const jl = (account: string, debit: number, credit: number) => ({ account, debit, credit });
const draft = (over: Partial<NewJournal> = {}): NewJournal => ({
  companyId: "co-sg",
  date: "2026-11-10",
  source: { type: "grn", id: "g1", key: sourceKey("grn", "g1") },
  memo: "t",
  lines: [jl("1310", 100, 0), jl("2100", 0, 100)],
  by: "usr-farah",
  at: "2026-12-14T10:00:00.000Z",
  ...over,
});

beforeEach(() => localStorage.clear());

describe("money seeds", () => {
  it("has SG and IN live and a draft third book", async () => {
    const books = (await bookRepo.list({})).items;
    expect(books.map((b) => [b.id, b.currency, b.status])).toEqual([["co-sg", "SGD", "active"], ["co-in", "INR", "active"], ["co-x", "USD", "draft"]]);
    expect(bookProblem(books[2])).toBeDefined();
    for (const b of books.slice(0, 2)) expect(b.settings.map((s) => s.status)).toEqual(["placeholder", "placeholder"]);
  });

  it("has 12 periods per live book, April to October closed", async () => {
    const ps = (await periodRepo.list({ pageSize: 100 })).items;
    expect(ps).toHaveLength(24);
    for (const p of ps) expect(p.status).toBe(p.no <= 7 ? "closed" : "open");
    expect(ps.find((p) => p.id === "co-in-2026-07")).toMatchObject({ start: "2026-10-01", end: "2026-10-31", closedBy: "usr-farah" });
  });
});

describe("journal repository", () => {
  it("is append-only", async () => {
    const r = await postJournals([draft()], finance);
    expect(r.ok).toBe(true);
    await expect(journalRepo.update("JE-SG-2627-000001", { memo: "x" })).rejects.toThrow();
    await expect(journalRepo.remove("JE-SG-2627-000001")).rejects.toThrow();
    expect((await journalRepo.list({})).total).toBe(1);
  });

  it("keeps manual drafts editable", async () => {
    const d = await draftRepo.create({ companyId: "co-sg", date: "2026-11-10", memo: "a", lines: [], by: "usr-farah" });
    expect((await draftRepo.update(d.id, { memo: "b" })).memo).toBe("b");
  });
});

describe("postJournals", () => {
  it("numbers per company and year, and sets the period", async () => {
    // Manual journals use open accounts: finance cannot post to control accounts.
    const open = { source: "manual" as const, lines: [jl("1100", 100, 0), jl("3000", 0, 100)] };
    const r = await postJournals([draft(), draft({ companyId: "co-in", ...open }), draft(open)], finance);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.posted.map((j) => [j.number, j.periodId])).toEqual([
      ["JE-SG-2627-000001", "co-sg-2026-08"],
      ["JE-IN-2627-000001", "co-in-2026-08"],
      ["JE-SG-2627-000002", "co-sg-2026-08"],
    ]);
  });

  it("skips a source key already posted, so a double click writes once", async () => {
    const [a, b] = await Promise.all([postJournals([draft()], finance), postJournals([draft()], finance)]);
    expect(a).toMatchObject({ ok: true, posted: [expect.anything()], skipped: [] });
    expect(b).toMatchObject({ ok: true, posted: [], skipped: [expect.anything()] });
    expect((await journalRepo.list({})).total).toBe(1);
  });

  it("writes nothing when any draft is refused", async () => {
    const r = await postJournals([draft(), draft({ source: "manual", date: "2026-10-15" })], finance);
    expect(r).toEqual({ ok: false, refusals: [{ index: 1, error: expect.stringContaining("closed") }] });
    expect((await journalRepo.list({})).total).toBe(0);
  });

  it("refuses the draft book, unbalanced lines and a role without money.post", async () => {
    expect(await postJournals([draft({ companyId: "co-x" })], finance)).toMatchObject({ ok: false });
    expect(await postJournals([draft({ lines: [jl("1310", 100, 0), jl("2100", 0, 90)] })], finance)).toMatchObject({ ok: false });
    const auditor = { ...finance, user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" as const } };
    expect(await postJournals([draft()], auditor)).toMatchObject({ ok: false });
    expect((await journalRepo.list({})).total).toBe(0);
  });
});

describe("books screens", () => {
  const as = (user: string, ui: React.ReactElement) => {
    localStorage.setItem(SESSION_KEY, user);
    return render(ui, { wrapper: AppProviders });
  };

  it("lists the books with the third as not set up", async () => {
    as("usr-anil", <BookList />);
    expect(await screen.findByRole("link", { name: "ENZI Singapore" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Third country" })).toBeInTheDocument();
    expect(screen.getAllByText("Live")).toHaveLength(2);
    expect(screen.getByText("Not set up")).toBeInTheDocument();
  });

  it("shows a book's currency, settings chips and chart", async () => {
    as("usr-farah", <BookDetail id="co-in" />);
    expect(await screen.findByRole("heading", { level: 1, name: "ENZI India" })).toBeInTheDocument();
    expect(screen.getByText("INR")).toBeInTheDocument();
    expect(screen.getByText("April")).toBeInTheDocument();
    expect(screen.getAllByText("Placeholder")).toHaveLength(2);
    expect(screen.getByText("Trade payables")).toBeInTheDocument();
  });

  it("says so for an unknown book", async () => {
    as("usr-farah", <BookDetail id="nope" />);
    expect(await screen.findByText("We could not find that book.")).toBeInTheDocument();
  });
});
