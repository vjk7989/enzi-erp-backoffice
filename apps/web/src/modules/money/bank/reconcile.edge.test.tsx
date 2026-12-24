// E23.10 edges: reconcile (spec e23-bank-reconciliation R9 with the worked example, §5, story E23.10; ADR-226).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { periodRepo, postJournals } from "../data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo, removeImport } from "./lines";
import { matchLine, undoMatch } from "./match";
import { finishReconciliation, reconRepo, undoReconciliation } from "./reconcile";
import { ReconcilePage } from "./reconcile-page";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/bank/view"),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ID = "bank-in-main";
const AT = "2026-12-22T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ANIL: Ctx = { user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" }, at: AT };
const ALL = { pageSize: 10_000 } as const;
const END = "2026-12-20";
/** 8,14,098.20: the worked example's closing balance. */
const CLOSING = 81409820;
const HEADER = "Date,Description,Reference,Amount\n";

const journal = (id: string, date: string, minor: number, type = "bank-test"): NewJournal => ({
  companyId: "co-in",
  date,
  source: { type, id, key: sourceKey(type, id) },
  memo: id,
  lines: [
    { account: "1100", debit: minor, credit: 0 },
    { account: "3000", debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: AT,
});
const stored = async () => (await lineRepo.list({ pageSize: 1000 })).items;
const lineNamed = async (description: string) => (await stored()).find((l) => l.description === description)!;
const recs = async () => (await reconRepo.list(ALL)).items;
const as = (userId: string) => localStorage.setItem(SESSION_KEY, userId);
const imported = async (csv: string) => importStatement(ID, HEADER + csv, DEFAULT_MAPPING, FARAH);
const categorise = async (description: string) =>
  expect(await matchLine(ID, (await lineNamed(description)).id, { journals: [], account: "6500" }, FARAH)).toEqual({ ok: true });

/** §3 worked example: opening 8,00,000, a payout of 14,348.20 on 10 Dec, a 250.00 charge on 11 Dec (categorised), and a 5,000 deposit still out. */
async function workedExample() {
  const posted = await postJournals(
    [
      journal("open", "2026-11-01", 80_000_000, "opening-balance"),
      journal("S1", "2026-12-10", 497_769, "settlement"),
      journal("S2", "2026-12-10", 546_589, "settlement"),
      journal("S3", "2026-12-10", 390_462, "settlement"),
      journal("DEP", "2026-12-15", 500_000),
    ],
    FARAH,
  );
  expect(posted.ok, JSON.stringify(posted)).toBe(true);
  expect(await imported("10/12/2026,Payout,,14348.20\n11/12/2026,BANK CHARGES,,-250.00\n")).toMatchObject({ ok: true });
  await categorise("BANK CHARGES");
}

/** The figure under a fact label on the page. */
const cell = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!.textContent;
const reasons = () => screen.queryByRole("list", { name: "Why it cannot be finished" });
const reasonTexts = () => within(reasons() ?? document.createElement("ul")).queryAllByRole("listitem").map((li) => li.textContent);

async function openReconcile() {
  as("usr-farah");
  const view = render(<ReconcilePage id={ID} />, { wrapper: AppProviders });
  const finish = (await screen.findByRole("button", { name: "Finish" })) as HTMLButtonElement;
  const type = (endDate: string | null, closing: string | null) => {
    if (endDate !== null) fireEvent.change(screen.getByLabelText("Statement end date"), { target: { value: endDate } });
    if (closing !== null) fireEvent.change(screen.getByLabelText("Closing balance"), { target: { value: closing } });
  };
  return { view, finish, type };
}

beforeAll(() => {
  // Radix uses pointer capture and scrollIntoView, which jsdom lacks.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
  resetAll();
  router.push.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the reconcile page (AC 1, 5)", () => {
  it("the difference is a dash until a closing is typed, then follows each keystroke; the book-to-bank explanation shows", async () => {
    await workedExample();
    const { finish, type } = await openReconcile();
    type(END, null);
    expect(cell("Cleared balance")).toBe("\u20b98,14,098.20");
    expect(cell("Difference")).toBe("—");
    expect(cell("Book balance")).toBe("—");
    expect(reasonTexts()).toEqual(["Enter the closing balance."]);
    expect(finish.disabled).toBe(true);

    type(null, "8,14,000");
    expect(cell("Difference")).toContain("98.20");
    expect(reasonTexts()).toEqual(["The difference is -98.20; it must be 0."]);
    expect(finish.disabled).toBe(true);

    type(null, "8,14,098.20");
    expect(cell("Difference")).toBe("\u20b90.00");
    expect(cell("Book balance")).toBe("\u20b98,19,098.20");
    expect(reasons()).toBeNull();
    expect(finish.disabled).toBe(false);
    expect(screen.getByText(/^Book balance = closing balance \+ entries not at the bank yet/)).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Entries not at the bank yet" })).getByText("DEP")).toBeInTheDocument();
  });

  it('an overdrawn "-1,234.50" is accepted; "1.234" (3 decimals) and "abc" are refused', async () => {
    const { finish, type } = await openReconcile();
    type(END, "-1,234.50");
    expect(reasonTexts()).toEqual(["The difference is -1234.50; it must be 0."]);
    expect(cell("Difference")).toContain("1,234.50");
    for (const bad of ["1.234", "abc"]) {
      type(null, bad);
      expect(reasonTexts()).toEqual(["Enter the closing balance."]);
      expect(cell("Difference")).toBe("—");
      expect(finish.disabled).toBe(true);
    }
  });

  it("end date tomorrow lists 'cannot be after today'; today does not; a non-date is refused by finish", async () => {
    const { finish, type } = await openReconcile();
    type("2026-12-23", "0");
    expect(reasonTexts()).toContain("The end date cannot be after today.");
    expect(finish.disabled).toBe(true);
    type("2026-12-22", null);
    expect(reasons()).toBeNull();
    expect(finish.disabled).toBe(false);
    expect(await finishReconciliation(ID, { endDate: "2026-12-23", closingMinor: 0 }, FARAH)).toEqual({
      ok: false,
      error: "The end date cannot be after today.",
    });
    expect(await finishReconciliation(ID, { endDate: "2026-02-30", closingMinor: 0 }, FARAH)).toEqual({ ok: false, error: "Choose the statement end date." });
    expect(await recs()).toEqual([]);
  });

  it("an unmatched line on the end date blocks finishing; with the end date the day before, it does not", async () => {
    await workedExample();
    expect(await imported("20/12/2026,Stray fee,,-10.00\n")).toMatchObject({ ok: true });
    const { finish, type } = await openReconcile();
    type(END, "8,14,098.20");
    expect(reasonTexts()).toEqual([`1 statement line up to ${END} is not matched.`]);
    expect(finish.disabled).toBe(true);
    type("2026-12-19", null);
    expect(reasons()).toBeNull();
    expect(finish.disabled).toBe(false);
  });

  it("-0 never shows: a '-0' or '-0.00' closing reads 0.00 everywhere", async () => {
    const { view, type } = await openReconcile();
    for (const zero of ["-0", "-0.00"]) {
      type(END, zero);
      expect(cell("Difference")).toBe("\u20b90.00");
      expect(cell("Book balance")).toBe("\u20b90.00");
      expect(view.container.textContent).not.toMatch(/-\u20b9?0\.00|\u20b9-0\.00/);
    }
  });
});

describe("finish (AC 2)", () => {
  it("stale page: a line is unmatched after the page loads, so Finish re-checks, refuses, and saves nothing", async () => {
    await workedExample();
    const { finish, type } = await openReconcile();
    type(END, "8,14,098.20");
    expect(finish.disabled).toBe(false);
    // Another tab undoes the charge's match; this page still holds the old lines.
    expect(await undoMatch(ID, (await lineNamed("BANK CHARGES")).id, FARAH)).toEqual({ ok: true });
    fireEvent.click(finish);
    expect(await screen.findByRole("alert")).toHaveTextContent(`1 statement line up to ${END} is not matched.`);
    expect(await recs()).toEqual([]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("a double click on Finish saves one record, finished by the user with a time", async () => {
    await workedExample();
    const { finish, type } = await openReconcile();
    type(END, "8,14,098.20");
    fireEvent.click(finish);
    fireEvent.click(finish);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/money/bank/view?id=${ID}`));
    const saved = await recs();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ accountId: ID, endDate: END, closingMinor: CLOSING, status: "finished", finishedBy: "usr-farah" });
    expect(saved[0]!.finishedAt).toMatch(/^2026-12-22T/);
  });

  it("a second reconciliation must end after the first: the same date is refused, the next day finishes", async () => {
    await workedExample();
    expect(await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, FARAH)).toEqual({ ok: true });
    expect(await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, FARAH)).toEqual({
      ok: false,
      error: `The end date must be after ${END}, the last reconciled date.`,
    });
    expect(await finishReconciliation(ID, { endDate: "2026-12-19", closingMinor: CLOSING }, FARAH)).toMatchObject({ ok: false });
    expect(await finishReconciliation(ID, { endDate: "2026-12-21", closingMinor: CLOSING }, FARAH)).toEqual({ ok: true });
    expect((await recs()).map((r) => r.endDate).sort()).toEqual([END, "2026-12-21"]);
  });
});

describe("the reconciled range is locked (AC 3)", () => {
  /** Reconciled to 11 Dec (the charge's date); a fee on 12 Dec sits in its own import, categorised. */
  async function reconciledTo11th() {
    await workedExample();
    expect(await imported("12/12/2026,Next day fee,,-10.00\n")).toMatchObject({ ok: true });
    await categorise("Next day fee");
    // Cleared to 11 Dec is the worked example's 8,14,098.20; the 12 Dec fee is after the end date.
    expect(await finishReconciliation(ID, { endDate: "2026-12-11", closingMinor: CLOSING }, FARAH)).toEqual({ ok: true });
  }

  it("undoMatch on a line on the end date is refused; on the day after it is allowed", async () => {
    await reconciledTo11th();
    const charge = await lineNamed("BANK CHARGES");
    expect(await undoMatch(ID, charge.id, FARAH)).toEqual({ ok: false, error: "This line is reconciled (to 2026-12-11). Undo that reconciliation first." });
    expect((await lineNamed("BANK CHARGES")).match).toBeTruthy();
    expect(await undoMatch(ID, (await lineNamed("Next day fee")).id, FARAH)).toEqual({ ok: true });
    expect((await lineNamed("Next day fee")).match).toBeFalsy();
  });

  it("removeImport with a line in range is refused and keeps every line; an import wholly after the range can go", async () => {
    await reconciledTo11th();
    const before = (await stored()).length;
    const charge = await lineNamed("BANK CHARGES");
    expect(await removeImport(ID, charge.importId, FARAH)).toEqual({
      ok: false,
      error: "This import has lines on or before 2026-12-11, the last reconciled date. Undo that reconciliation first.",
    });
    expect(await stored()).toHaveLength(before);
    const fee = await lineNamed("Next day fee");
    expect(await undoMatch(ID, fee.id, FARAH)).toEqual({ ok: true });
    expect(await removeImport(ID, fee.importId, FARAH)).toEqual({ ok: true });
    expect(await stored()).toHaveLength(before - 1);
  });

  it("importing a line dated on the reconciled date is refused; the day after is accepted", async () => {
    await reconciledTo11th();
    const before = (await stored()).length;
    expect(await imported("11/12/2026,Late on the day,,1.00\n")).toEqual({
      ok: false,
      error: "Line 2: 2026-12-11 is on or before the last reconciled date, 2026-12-11.",
    });
    expect(await stored()).toHaveLength(before);
    expect(await imported("12/12/2026,Day after,,1.00\n")).toMatchObject({ ok: true });
    expect(await stored()).toHaveLength(before + 1);
  });
});

describe("undo (AC 4)", () => {
  /** Two finished reconciliations: to 11 Dec, then to 20 Dec. */
  async function twoFinished() {
    await workedExample();
    expect(await finishReconciliation(ID, { endDate: "2026-12-11", closingMinor: CLOSING }, FARAH)).toEqual({ ok: true });
    expect(await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, { ...FARAH, at: "2026-12-22T05:00:00.000Z" })).toEqual({ ok: true });
    const all = await recs();
    return { older: all.find((r) => r.endDate === "2026-12-11")!, latest: all.find((r) => r.endDate === END)! };
  }
  const december = async () => (await periodRepo.list({ pageSize: 1000 })).items.find((p) => p.companyId === "co-in" && p.start === "2026-12-01")!;

  it("the older of two finished records cannot be undone; an undone one cannot be undone again", async () => {
    const { older, latest } = await twoFinished();
    expect(await undoReconciliation(older.id, FARAH)).toEqual({ ok: false, error: "Only the latest reconciliation can be undone." });
    expect((await reconRepo.get(older.id))?.status).toBe("finished");
    expect(await undoReconciliation(latest.id, FARAH)).toEqual({ ok: true });
    expect(await undoReconciliation(latest.id, FARAH)).toEqual({ ok: false, error: "This reconciliation is already undone." });
  });

  it("the end-date month closed, or with no period at all, refuses the undo and the record stays finished", async () => {
    const { latest } = await twoFinished();
    const dec = await december();
    await periodRepo.update(dec.id, { status: "closed" });
    expect(await undoReconciliation(latest.id, FARAH)).toEqual({ ok: false, error: `The month holding ${END} is closed.` });
    await periodRepo.remove(dec.id);
    expect(await undoReconciliation(latest.id, FARAH)).toEqual({ ok: false, error: `The month holding ${END} is closed.` });
    expect((await reconRepo.get(latest.id))?.status).toBe("finished");
  });

  it("undo on the account page marks Undone with who and when; Reconciled to falls back to the previous date, then Never", async () => {
    const { older, latest } = await twoFinished();
    as("usr-farah");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Past reconciliations" });
    expect(cell("Reconciled to")).toBe(END);
    // Only the latest offers Undo.
    expect(within(table).queryByRole("button", { name: "Undo reconciliation to 2026-12-11" })).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: `Undo reconciliation to ${END}` }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo reconciliation" }));
    await waitFor(() => expect(cell("Reconciled to")).toBe("2026-12-11"));
    const undone = (await reconRepo.get(latest.id))!;
    expect(undone).toMatchObject({ status: "undone", undoneBy: "usr-farah", finishedBy: "usr-farah" });
    expect(undone.undoneAt).toMatch(/^2026-12-22T/);
    const after = screen.getByRole("table", { name: "Past reconciliations" });
    expect(within(after).getByText("Undone")).toBeInTheDocument();
    expect(within(after).getByText(/Undone by Farah Khan/)).toBeInTheDocument();

    fireEvent.click(within(after).getByRole("button", { name: "Undo reconciliation to 2026-12-11" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo reconciliation" }));
    await waitFor(() => expect(cell("Reconciled to")).toBe("Never"));
    expect((await reconRepo.get(older.id))?.status).toBe("undone");
    expect(await recs()).toHaveLength(2);
  });
});

describe("auditors (permission)", () => {
  it("an auditor sees no Reconcile, Finish or Undo, and direct calls are refused", async () => {
    await workedExample();
    expect(await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, ANIL)).toEqual({ ok: false, error: "Only finance or the founder can reconcile." });
    expect(await recs()).toEqual([]);
    expect(await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, FARAH)).toEqual({ ok: true });
    const [rec] = await recs();
    expect(await undoReconciliation(rec!.id, ANIL)).toEqual({ ok: false, error: "Only finance or the founder can reconcile." });
    expect((await reconRepo.get(rec!.id))?.status).toBe("finished");

    as("usr-anil");
    const detail = render(<BankDetail id={ID} />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Past reconciliations" });
    expect(screen.queryByRole("link", { name: "Reconcile" })).toBeNull();
    expect(within(table).queryByRole("button", { name: /^Undo/ })).toBeNull();
    detail.unmount();

    render(<ReconcilePage id={ID} />, { wrapper: AppProviders });
    expect(await screen.findByText("Only finance or the founder can reconcile.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
  });
});
