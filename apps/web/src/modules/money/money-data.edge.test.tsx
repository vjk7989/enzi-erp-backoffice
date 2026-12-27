// S6.11 edges: money repos, postJournals (all or nothing, serial, numbering, skip vs refuse) and the books screens per role.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import ViewPage from "@/app/(console)/money/books/view/page";
import ListPage from "@/app/(console)/money/books/page";
import { AppProviders } from "@/src/data/providers";
import accountsSeed from "@/src/data/seed/money/accounts.json";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";
import { nav as menu } from "@/src/shell/nav";

import { STARTER_CHART } from "@enzi/domain/finance/books";
import { JournalSchema, sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { BookDetail } from "./books/detail";
import { BookList } from "./books/list";
import { companyCode, draftRepo, fiscalYearCode, journalRepo, postJournals } from "./data";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/books"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.query),
  notFound: vi.fn(),
}));

type Role = Ctx["user"]["role"];
const ctxOf = (id: string, role: Role): Ctx => ({ user: { id, name: id, role }, at: "2026-12-14T10:00:00.000Z" });
const finance = ctxOf("usr-farah", "finance");
const founder = ctxOf("usr-sujith", "founder");
const jl = (account: string, debit: number, credit: number) => ({ account, debit, credit });
let seq = 0;
const grn = (id: string) => ({ type: "grn", id, key: sourceKey("grn", id) });
const draft = (over: Partial<NewJournal> = {}): NewJournal => ({
  companyId: "co-sg",
  date: "2026-11-10",
  source: grn(`g-${++seq}`),
  memo: "t",
  lines: [jl("1310", 100, 0), jl("2100", 0, 100)],
  by: "usr-farah",
  at: "2026-12-14T10:00:00.000Z",
  ...over,
});
const stored = async () => (await journalRepo.list({ pageSize: 10_000 })).items;

beforeEach(() => {
  localStorage.clear();
  nav.query = "";
});

describe("helpers", () => {
  it("company and fiscal-year codes", () => {
    expect(companyCode("co-sg")).toBe("SG");
    expect(companyCode("co-in")).toBe("IN");
    expect(fiscalYearCode(2026)).toBe("2627");
    expect(fiscalYearCode(2099)).toBe("9900");
    expect(fiscalYearCode(2000)).toBe("0001");
  });
});

describe("repositories (AC 1)", () => {
  it("journal store: create works, update and remove throw and change nothing", async () => {
    const r = await postJournals([draft({ memo: "orig" })], finance);
    expect(r.ok).toBe(true);
    await expect(journalRepo.update("JE-SG-2627-000001", { memo: "x" })).rejects.toThrow(/reverse/);
    await expect(journalRepo.remove("JE-SG-2627-000001")).rejects.toThrow(/reverse/);
    await expect(journalRepo.update("JE-missing", { memo: "x" })).rejects.toThrow(/reverse/);
    await expect(journalRepo.remove("JE-missing")).rejects.toThrow(/reverse/);
    const [j] = await stored();
    expect(j).toMatchObject({ id: "JE-SG-2627-000001", memo: "orig" });
    expect(() => JournalSchema.parse(j)).not.toThrow();
  });

  it("manual drafts: id prefix jd, editable, removable, invalid rejected", async () => {
    const d = await draftRepo.create({ companyId: "co-in", date: "2026-11-10", memo: "a", lines: [], by: "usr-farah" });
    expect(d.id).toMatch(/^jd-/);
    expect((await draftRepo.update(d.id, { lines: [jl("1100", 5, 0)] })).lines).toHaveLength(1);
    await draftRepo.remove(d.id);
    expect((await draftRepo.list({})).total).toBe(0);
    await expect(draftRepo.create({ companyId: "", date: "2026-11-10", memo: "a", lines: [], by: "usr-farah" })).rejects.toThrow();
    await expect(draftRepo.create({ companyId: "co-sg", date: "2026-11-10", memo: "a", lines: [], by: "" })).rejects.toThrow();
  });
});

describe("postJournals permission (AC 2, AC 5)", () => {
  it.each([
    ["auditor", "usr-anil"],
    ["store", "usr-priya"],
    ["designer", "usr-kabir"],
    ["sourcing", "usr-aditi"],
    ["warehouse", "usr-rajesh"],
  ] as [Role, string][])("%s cannot post, even an empty batch, and nothing is written", async (role, id) => {
    expect(await postJournals([draft()], ctxOf(id, role))).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringMatching(/finance or the founder/) }] });
    expect((await postJournals([], ctxOf(id, role))).ok).toBe(false);
    expect(await stored()).toHaveLength(0);
  });

  it("the founder can post", async () => {
    expect(await postJournals([draft()], founder)).toMatchObject({ ok: true, posted: [{ number: "JE-SG-2627-000001" }] });
  });

  it("an empty batch by finance is ok and writes nothing", async () => {
    expect(await postJournals([], finance)).toEqual({ ok: true, posted: [], skipped: [] });
    expect(await stored()).toHaveLength(0);
  });
});

describe("postJournals refusals: all or nothing (AC 2)", () => {
  it("2 good + 1 bad → nothing written, only the bad index reported", async () => {
    const r = await postJournals([draft(), draft({ lines: [jl("1310", 100, 0), jl("2100", 0, 99)] }), draft({ companyId: "co-in" })], finance);
    expect(r).toEqual({ ok: false, refusals: [{ index: 1, error: expect.stringMatching(/not equal/) }] });
    expect(await stored()).toHaveLength(0);
  });

  it("several bad drafts each get their own refusal, in order", async () => {
    const r = await postJournals([draft({ date: "2026-10-31" }), draft(), draft({ companyId: "co-x" }), draft({ date: "2027-04-01" })], finance);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusals.map((x) => x.index)).toEqual([0, 2, 3]);
  });

  it("posting into October 2026 (closed) is refused naming the period", async () => {
    const r = await postJournals([draft({ date: "2026-10-15" })], finance);
    expect(r).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringContaining("co-sg-2026-07") }] });
    const r2 = await postJournals([draft({ companyId: "co-in", date: "2026-04-01" })], finance);
    expect(r2).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringContaining("co-in-2026-01") }] });
  });

  it("boundary: 2026-10-31 closed, 2026-11-01 open", async () => {
    expect((await postJournals([draft({ date: "2026-10-31" })], finance)).ok).toBe(false);
    expect(await postJournals([draft({ date: "2026-11-01" })], finance)).toMatchObject({ ok: true, posted: [{ periodId: "co-sg-2026-08" }] });
  });

  it("FY boundary: 2027-03-31 posts into period 12; 2027-04-01 and 2026-03-31 have no period", async () => {
    expect(await postJournals([draft({ date: "2027-03-31" })], finance)).toMatchObject({
      ok: true,
      posted: [{ periodId: "co-sg-2026-12", number: "JE-SG-2627-000001" }],
    });
    expect(await postJournals([draft({ date: "2027-04-01" })], finance)).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringContaining("No period covers 2027-04-01") }] });
    expect(await postJournals([draft({ date: "2026-03-31" })], finance)).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringContaining("No period covers") }] });
  });

  it("an unreal date is refused", async () => {
    for (const date of ["2026-11-31", "2026-13-01", "", "10/11/2026"]) {
      expect((await postJournals([draft({ date })], finance)).ok, date).toBe(false);
    }
    expect(await stored()).toHaveLength(0);
  });

  it("draft book co-x and an unknown company are refused", async () => {
    expect(await postJournals([draft({ companyId: "co-x" })], finance)).toMatchObject({ ok: false, refusals: [{ index: 0 }] });
    expect(await postJournals([draft({ companyId: "co-zz" })], finance)).toEqual({ ok: false, refusals: [{ index: 0, error: expect.stringContaining("co-zz") }] });
    expect(await postJournals([draft({ companyId: "" })], finance)).toMatchObject({ ok: false });
  });

  it("an account outside the chart and a one-line journal are refused", async () => {
    expect(await postJournals([draft({ lines: [jl("9999", 1, 0), jl("2100", 0, 1)] })], finance)).toMatchObject({ ok: false });
    expect(await postJournals([draft({ lines: [jl("1310", 0, 0)] })], finance)).toMatchObject({ ok: false });
    expect(await stored()).toHaveLength(0);
  });

  it("a refused batch consumes no number", async () => {
    await postJournals([draft(), draft({ date: "2026-10-01" })], finance);
    expect(await postJournals([draft()], finance)).toMatchObject({ ok: true, posted: [{ number: "JE-SG-2627-000001" }] });
  });
});

describe("postJournals skip vs refuse (AC 2)", () => {
  it("same source key twice in one batch → one posted, one skipped", async () => {
    const src = grn("dup");
    const r = await postJournals([draft({ source: src }), draft({ source: src })], finance);
    expect(r).toMatchObject({ ok: true, posted: [{ number: "JE-SG-2627-000001" }], skipped: [{ source: src }] });
    expect(await stored()).toHaveLength(1);
  });

  it("a key posted earlier is skipped and takes no number", async () => {
    const src = grn("earlier");
    await postJournals([draft({ source: src })], finance);
    const r = await postJournals([draft({ source: src }), draft()], finance);
    expect(r).toMatchObject({ ok: true, posted: [{ number: "JE-SG-2627-000002" }], skipped: [{ source: src }] });
  });

  it("skip plus refusal in one batch → refused, nothing written", async () => {
    const src = grn("mix");
    await postJournals([draft({ source: src })], finance);
    const r = await postJournals([draft({ source: src }), draft(), draft({ date: "2026-09-01" })], finance);
    expect(r).toEqual({ ok: false, refusals: [{ index: 2, error: expect.any(String) }] });
    expect(await stored()).toHaveLength(1);
  });

  it("a duplicate key that is also invalid is refused, not skipped", async () => {
    const src = grn("bad-dup");
    await postJournals([draft({ source: src })], finance);
    expect(await postJournals([draft({ source: src, date: "2026-10-02" })], finance)).toMatchObject({ ok: false });
  });

  it("manual journals are never skipped, even identical ones", async () => {
    const manual = { source: "manual" as const, lines: [jl("1100", 100, 0), jl("3000", 0, 100)] };
    const r = await postJournals([draft(manual), draft(manual)], finance);
    expect(r).toMatchObject({ ok: true, skipped: [] });
    if (r.ok) expect(r.posted.map((j) => j.number)).toEqual(["JE-SG-2627-000001", "JE-SG-2627-000002"]);
  });
});

describe("postJournals numbering (AC 2)", () => {
  it("SG and IN number independently", async () => {
    const r = await postJournals([draft({ companyId: "co-in" }), draft({ companyId: "co-in" }), draft(), draft({ companyId: "co-in" })], finance);
    if (!r.ok) throw new Error("refused");
    expect(r.posted.map((j) => j.number)).toEqual(["JE-IN-2627-000001", "JE-IN-2627-000002", "JE-SG-2627-000001", "JE-IN-2627-000003"]);
  });

  it("reads the store fresh: a journal written outside the call is counted, gaps continue from the highest", async () => {
    const outside = { ...draft(), number: "JE-SG-2627-000005", periodId: "co-sg-2026-08" };
    await journalRepo.createWithId(outside.number, outside);
    const r = await postJournals([draft(), draft({ companyId: "co-in" })], finance);
    if (!r.ok) throw new Error("refused");
    expect(r.posted.map((j) => j.number)).toEqual(["JE-SG-2627-000006", "JE-IN-2627-000001"]);
  });

  it("concurrent calls with distinct sources get unique consecutive numbers", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => postJournals([draft(), draft({ companyId: "co-in" })], finance)));
    expect(results.every((r) => r.ok)).toBe(true);
    const numbers = (await stored()).map((j) => j.number).sort();
    expect(numbers).toHaveLength(10);
    expect(new Set(numbers).size).toBe(10);
    expect(numbers.filter((n) => n.startsWith("JE-SG-2627-"))).toEqual(Array.from({ length: 5 }, (_, i) => `JE-SG-2627-00000${i + 1}`));
  });

  it("a refused call running alongside a good one does not block it", async () => {
    const [bad, good] = await Promise.all([postJournals([draft({ date: "2026-05-05" })], finance), postJournals([draft()], finance)]);
    expect(bad.ok).toBe(false);
    expect(good).toMatchObject({ ok: true, posted: [{ number: "JE-SG-2627-000001" }] });
  });

  it("triple click on the same draft writes once", async () => {
    const d = draft();
    const rs = await Promise.all([postJournals([d], finance), postJournals([d], finance), postJournals([d], finance)]);
    expect(rs.filter((r) => r.ok && r.posted.length === 1)).toHaveLength(1);
    expect(rs.filter((r) => r.ok && r.skipped.length === 1)).toHaveLength(2);
    expect(await stored()).toHaveLength(1);
  });

  it("posted journals keep the draft fields and gain number and periodId", async () => {
    const d = draft({ companyId: "co-in", date: "2027-01-15", memo: "keep" });
    const r = await postJournals([d], finance);
    expect(r).toMatchObject({ ok: true, posted: [{ ...d, number: "JE-IN-2627-000001", periodId: "co-in-2026-10" }] });
  });
});

describe("books screens (AC 3, AC 5)", () => {
  const as = (user: string, ui: React.ReactElement) => {
    localStorage.setItem(SESSION_KEY, user);
    return render(ui, { wrapper: AppProviders });
  };
  const ddFor = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling;

  it("list links each book to its view page", async () => {
    as("usr-farah", <BookList />);
    expect(await screen.findByRole("link", { name: "ENZI India" })).toHaveAttribute("href", "/money/books/view?id=co-in");
    expect(screen.getByRole("link", { name: "ENZI Singapore" })).toHaveAttribute("href", "/money/books/view?id=co-sg");
    expect(screen.getByRole("link", { name: "Third country" })).toHaveAttribute("href", "/money/books/view?id=co-x");
    expect(screen.getAllByText("Live")).toHaveLength(2);
    expect(screen.getAllByText("Not set up")).toHaveLength(1);
  });

  it("detail shows the company name, not its id", async () => {
    as("usr-farah", <BookDetail id="co-sg" />);
    await screen.findByRole("heading", { level: 1, name: "ENZI Singapore" });
    expect(ddFor("Company")).toHaveTextContent("ENZI Singapore");
    expect(ddFor("Currency")).toHaveTextContent("SGD");
    expect(ddFor("Fiscal year starts")).toHaveTextContent("April");
    expect(screen.queryByText("co-sg")).not.toBeInTheDocument();
  });

  // E8.6 spec change (§4 item 1): the card lists the live chart (45 system + 8 founder accounts; 1330 joined with E18.2, 2170 with E20.2, 6010 and 6210 with E35.1, 1200, 4020 and 6600 with E25.4), sorted by code.
  it("detail renders the whole live 53-account chart", async () => {
    as("usr-farah", <BookDetail id="co-in" />);
    const table = await screen.findByRole("table", { name: "Chart of accounts" });
    expect(STARTER_CHART).toHaveLength(45);
    const box = within(table.parentElement!.parentElement!);
    expect(await box.findByText("1–25 of 53")).toBeInTheDocument();
    const seen = within(table).getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent);
    for (const shown of ["26–50 of 53", "51–53 of 53"]) {
      fireEvent.click(box.getByRole("button", { name: "Next" }));
      expect(await box.findByText(shown)).toBeInTheDocument();
      seen.push(...within(table).getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent));
    }
    const seeded = accountsSeed.map((a) => a.code).sort();
    expect(seeded).toHaveLength(53);
    expect(seen).toEqual(seeded);
    expect(seen).toEqual(expect.arrayContaining(["6300", "6310", "6320", "6330", "6400", "6410", "6420", "6500"]));
  });

  it("settings show labels, values and Placeholder chips, and no Confirmed chip", async () => {
    as("usr-farah", <BookDetail id="co-in" />);
    const table = await screen.findByRole("table", { name: "Book settings" });
    expect(within(table).getByText("Transfer markup %")).toBeInTheDocument();
    expect(within(table).getByText("10")).toBeInTheDocument();
    expect(within(table).getByText("Import IGST recoverable")).toBeInTheDocument();
    expect(within(table).getByText("Yes")).toBeInTheDocument();
    expect(within(table).getAllByText("Placeholder")).toHaveLength(2);
    expect(within(table).queryByText("Confirmed")).not.toBeInTheDocument();
  });

  it("the third-country book says it is not set up and lists its settings as not set", async () => {
    as("usr-farah", <BookDetail id="co-x" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Third country" })).toBeInTheDocument();
    expect(screen.getByText(/Third country — not set up/)).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Book settings" });
    expect(within(table).getAllByText("Not set")).toHaveLength(2);
    expect(within(table).queryByText("Placeholder")).not.toBeInTheDocument();
    expect(ddFor("Company")?.textContent?.trim()).not.toBe("");
  });

  // E8.6 spec change: money.post holders (finance, founder) get the "Edit chart" link (AC5); nothing else editable.
  it.each([["usr-farah"], ["usr-sujith"]])("%s sees a read-only detail except the Edit chart link", async (user) => {
    as(user, <BookDetail id="co-sg" />);
    await screen.findByRole("heading", { level: 1, name: "ENZI Singapore" });
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /edit|confirm|save|post/i })).not.toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Edit chart" })).toHaveAttribute("href", "/money/books/chart");
    expect(screen.getAllByRole("link", { name: /edit/i })).toHaveLength(1);
  });

  it.each([["usr-anil"]])("%s sees a read-only detail: no inputs, no edit or confirm action", async (user) => {
    as(user, <BookDetail id="co-sg" />);
    await screen.findByRole("heading", { level: 1, name: "ENZI Singapore" });
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /edit|confirm|save|post/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /edit/i })).not.toBeInTheDocument();
  });

  it.each([
    ["usr-farah", true],
    ["usr-sujith", true],
    ["usr-anil", true],
    ["usr-kabir", false],
    ["usr-priya", false],
    ["usr-aditi", false],
    ["usr-rajesh", false],
    ["usr-meera", false],
    ["usr-neha", false],
  ] as const)("guard at /money/books: %s sees=%s", async (user, sees) => {
    vi.mocked(usePathname).mockReturnValue("/money/books");
    as(
      user,
      <AreaGuard>
        <BookList />
      </AreaGuard>,
    );
    if (sees) {
      expect(await screen.findByRole("link", { name: "ENZI India" })).toBeInTheDocument();
    } else {
      expect(screen.getByText("You don't have access to Money.")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { level: 1, name: "Books" })).not.toBeInTheDocument();
    }
  });

  it.each([["usr-kabir"], ["usr-priya"]])("guard at /money/books/view?id=co-sg blocks %s", (user) => {
    vi.mocked(usePathname).mockReturnValue("/money/books/view");
    as(
      user,
      <AreaGuard>
        <BookDetail id="co-sg" />
      </AreaGuard>,
    );
    expect(screen.getByText("You don't have access to Money.")).toBeInTheDocument();
  });
});

describe("books routes", () => {
  const dir = join(process.cwd(), "app", "(console)", "money", "books");
  const ui = (el: React.ReactElement) => {
    localStorage.setItem(SESSION_KEY, "usr-anil");
    return render(el, { wrapper: AppProviders });
  };

  it.each(["page.tsx", "view/page.tsx"])("%s exists", (f) => {
    expect(existsSync(join(dir, f))).toBe(true);
  });

  it("every money menu entry has its own page", () => {
    const money = menu.find((i) => i.href === "/money")!;
    const hrefs = [...new Set([money.href, ...(money.children ?? []).map((c) => c.href)])];
    expect(hrefs.length).toBeGreaterThan(1);
    for (const href of hrefs) {
      expect(existsSync(join(process.cwd(), "app", "(console)", ...href.slice(1).split("/"), "page.tsx")), href).toBe(true);
    }
  });

  it("list route renders", async () => {
    ui(<ListPage />);
    expect(await screen.findByRole("link", { name: "ENZI Singapore" })).toBeInTheDocument();
  });

  it("view route with ?id=co-in renders the book", async () => {
    nav.query = "id=co-in";
    ui(<ViewPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "ENZI India" })).toBeInTheDocument();
  });

  it("view route with an unknown id says not found", async () => {
    nav.query = "id=co-zz";
    ui(<ViewPage />);
    expect(await screen.findByText("We could not find that book.")).toBeInTheDocument();
  });

  it("view route without an id or a blank id asks to choose one", async () => {
    for (const q of ["", "id=", "id=%20"]) {
      nav.query = q;
      const { unmount } = ui(<ViewPage />);
      expect(await screen.findByText("No record was chosen."), q).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to books" })).toHaveAttribute("href", "/money/books");
      unmount();
    }
  });
});
