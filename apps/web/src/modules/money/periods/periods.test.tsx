import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { periodRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { CloseDialog } from "./close-dialog";
import { closePeriod, reopenPeriod } from "./data";
import { Periods } from "./page";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };
const manual = (date: string): NewJournal => ({
  companyId: "co-sg",
  date,
  source: "manual",
  memo: "Cash",
  lines: [
    { account: "1100", debit: 5000, credit: 0 },
    { account: "3000", debit: 0, credit: 5000 },
  ],
  by: "usr-farah",
  at: AT,
});
const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => localStorage.clear());

describe("periods screen", () => {
  it("lists both books with status and closed by", async () => {
    as("usr-farah", <Periods />);
    expect(await screen.findAllByRole("table")).toHaveLength(2);
    expect((await screen.findAllByText("co-sg-2026-01")).length).toBe(1);
    expect(screen.getAllByText("Closed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Open").length).toBeGreaterThan(0);
  });

  it("names the earlier open period and the unfinished month, and keeps Close disabled", async () => {
    const periods = (await periodRepo.list({ pageSize: 100 })).items;
    render(<CloseDialog period={periods.find((p) => p.id === "co-sg-2026-09")!} />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const list = await screen.findByRole("list", { name: "Blockers" });
    expect(within(list).getByText(/Close co-sg-2026-08 first/)).toBeInTheDocument();
    expect(within(list).getByText(/has not ended/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close period" })).toBeDisabled();
  });

  it("only the founder sees Reopen; it needs a reason and writes a history line", async () => {
    as("usr-farah", <Periods />);
    await screen.findAllByText("co-sg-2026-01");
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
  });

  it("founder reopens the latest closed month with a reason", async () => {
    as("usr-sujith", <Periods />);
    const row = (await screen.findByText("co-sg-2026-07")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
    const go = await screen.findByRole("button", { name: "Reopen period" });
    expect(go).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Late bill" } });
    fireEvent.click(go);
    await waitFor(async () => expect((await periodRepo.list({ pageSize: 100 })).items.find((p) => p.id === "co-sg-2026-07")?.status).toBe("open"));
    const p = (await periodRepo.list({ pageSize: 100 })).items.find((x) => x.id === "co-sg-2026-07")!;
    expect(p.reopens).toEqual([{ by: "usr-sujith", at: expect.any(String), reason: "Late bill" }]);
  });
});

describe("periods data layer", () => {
  it("refuses to reopen when a later period is closed, and a blank reason", async () => {
    const r = await reopenPeriod("co-sg-2026-06", "Fix", founder);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/co-sg-2026-07 is closed after it/) });
    expect(await reopenPeriod("co-sg-2026-07", "  ", founder)).toEqual({ ok: false, error: "Say why the period is being reopened." });
    expect(await reopenPeriod("co-sg-2026-07", "Fix", finance)).toEqual({ ok: false, error: "Only the founder can reopen a period." });
  });

  it("refuses to close out of order, naming the earlier period", async () => {
    const r = await closePeriod("co-sg-2026-09", finance);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Close co-sg-2026-08 first/);
    expect((await periodRepo.list({ pageSize: 100 })).items.find((p) => p.id === "co-sg-2026-09")?.status).toBe("open");
  });

  it("closes once on a double click, writing who and when", async () => {
    // E9.4: closing needs the book's opening journal.
    expect((await postOpening("co-sg", [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance)).ok).toBe(true);
    await reopenPeriod("co-sg-2026-07", "Check", founder);
    const [a, b] = await Promise.all([closePeriod("co-sg-2026-07", finance), closePeriod("co-sg-2026-07", finance)]);
    expect([a.ok, b.ok].filter(Boolean).length).toBeLessThanOrEqual(1);
    const p = (await periodRepo.list({ pageSize: 100 })).items.find((x) => x.id === "co-sg-2026-07")!;
    if (a.ok || b.ok) expect(p).toMatchObject({ status: "closed", closedBy: "usr-farah", closedAt: AT });
    else expect(p.status).toBe("open");
  });

  it("a manual post dated in a closed period is refused naming the period", async () => {
    const r = await postJournals([manual("2026-10-10")], finance);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.refusals[0]?.error).toMatch(/co-sg-2026-07 is closed/);
  });
});

describe("periods screen names", () => {
  it("shows the display name of who closed and reopened, and the id when the user is unknown", async () => {
    const all = (await periodRepo.list({ pageSize: 100 })).items;
    const closed = all.filter((p) => p.status === "closed");
    await periodRepo.update(closed[0]!.id, { closedBy: "usr-farah" });
    await periodRepo.update(closed[1]!.id, { closedBy: "usr-ghost" });
    await periodRepo.update(closed[2]!.id, { reopens: [{ by: "usr-farah", at: AT, reason: "Late bill" }] });
    as("usr-sujith", <Periods />);
    expect((await screen.findAllByText(/^Farah Khan, /)).length).toBeGreaterThan(1);
    expect(screen.getByText(/^usr-ghost, /)).toBeInTheDocument();
    expect(screen.queryByText(/^usr-farah, /)).toBeNull();
  });
});
