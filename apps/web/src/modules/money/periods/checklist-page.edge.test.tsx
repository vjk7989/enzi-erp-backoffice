// E9.5 edges: the month close checklist page (/money/periods/view?id=), from the diff and §4.2-4.3 / R3 of the E9 epic.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { areaForPath } from "@/src/shell/nav";
import { recordHref } from "@/src/shell/links";

import { formatDate, toast } from "@enzi/ui";
import type { Period } from "@enzi/domain/finance/calendar";
import { reverseJournal } from "@enzi/domain/finance/journal";
import { OPENING_SOURCE } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { sessionRepo } from "../../selling/till/data";
import { draftRepo, journalRepo, periodRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { postNewEvents } from "../posting";
import { CloseChecklistPage } from "./checklist-page";
import { closePeriod } from "./data";
import { Periods } from "./page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-14T04:30:00.000Z"; // 10:00 on 14 Dec in Kolkata: November has ended, December has not
const SG_NOV = "co-sg-2026-08";
const SG_DEC = "co-sg-2026-09";
const IN_NOV = "co-in-2026-08";
const IN_OCT = "co-in-2026-07"; // closed in the seed by usr-farah
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };

const LABELS = [
  "Earlier months are closed",
  "The month has ended",
  "Everything is posted to the books",
  "No draft journals are waiting",
  "No posting exceptions are open",
  "Adviser settings are confirmed",
  "Opening balances are posted",
];

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const page = (id: string, userId = "usr-farah") => as(userId, <CloseChecklistPage periodId={id} />);
const checklist = () => screen.findByRole("list", { name: "Close checklist" });
/** The checklist rows (direct children only, so the exceptions sub-list is not counted). */
const rows = async () => Array.from((await checklist()).children) as HTMLElement[];
const row = async (label: string) => (await rows()).find((li) => within(li).queryByText(label, { exact: true }))!;
const pillOf = (li: HTMLElement) => within(li).getByText(/^(Done|To do)$/).textContent;
const period = async (id: string): Promise<Period> => (await periodRepo.list({ pageSize: 1000 })).items.find((p) => p.id === id)!;
const mustOk = async (p: Promise<{ ok: true } | { ok: false; error: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
const postAll = async () => expect((await postNewEvents(finance)).refusal).toBeUndefined();
const openBook = (companyId: string) => mustOk(postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance));
const draftIn = (companyId: string, date: string) =>
  draftRepo.create({
    companyId,
    date,
    memo: "Draft",
    lines: [
      { account: "1100", debit: 5000, credit: 0 },
      { account: "3000", debit: 0, credit: 5000 },
    ],
    by: "usr-farah",
  });
/** Everything on India's November is done: events posted, opening balances posted. */
const readyInNov = async () => {
  await postAll();
  await openBook("co-in");
};
const closeButton = () => screen.getByRole("button", { name: "Close period" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("AC1 the page: header, the seven rows in order, pills and labels", () => {
  it("India's November without opening balances: title, subtitle, Open pill, back link and the R3.1 rows in order", async () => {
    page(IN_NOV);
    const items = await rows();
    expect(items.map((li) => LABELS.find((l) => within(li).queryByText(l, { exact: true })))).toEqual(LABELS);
    expect(screen.getByRole("heading", { level: 1, name: "Month close: Nov 2026" })).toBeInTheDocument();
    expect(screen.getByText("ENZI India · 2026-11-01 to 2026-11-30")).toBeInTheDocument();
    expect(screen.getByText("Open", { exact: true })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to periods" })).toHaveAttribute("href", "/money/periods");
    const opening = await row("Opening balances are posted");
    expect(pillOf(opening)).toBe("To do");
    expect(within(opening).getByText("The opening balances are not posted yet.")).toBeInTheDocument();
  });

  it("R3 worked example: after posting events only the opening row is To do; once opened every row is Done and has no link", async () => {
    await postAll();
    page(IN_NOV);
    await checklist();
    expect((await rows()).map(pillOf)).toEqual(["Done", "Done", "Done", "Done", "Done", "Done", "To do"]);
    await openBook("co-in");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(async () => expect((await rows()).map(pillOf)).toEqual(Array(7).fill("Done")));
    for (const li of await rows()) expect(within(li).queryByRole("link")).toBeNull();
  });

  it("a December month in the Singapore book is titled Dec 2026 with ENZI Singapore", async () => {
    page(SG_DEC);
    await checklist();
    expect(screen.getByRole("heading", { level: 1, name: "Month close: Dec 2026" })).toBeInTheDocument();
    expect(screen.getByText(/^ENZI Singapore · 2026-12-01 to 2026-12-31$/)).toBeInTheDocument();
  });
});

describe("AC1 every To do row links where it can be cleared", () => {
  it("November SG on the seed with a draft and a placeholder journal: posted, drafts, settings and opening rows link to their screens", async () => {
    await draftIn("co-sg", "2026-11-30");
    const placeholder = await postJournals(
      [
        {
          companyId: "co-sg",
          date: "2026-11-15",
          source: "manual",
          memo: "Cash",
          placeholder: true,
          lines: [
            { account: "1100", debit: 5000, credit: 0 },
            { account: "3000", debit: 0, credit: 5000 },
          ],
          by: "usr-farah",
          at: AT,
        },
      ],
      finance,
    );
    expect(placeholder.ok).toBe(true);
    page(SG_NOV);
    await checklist();
    const expected: [string, string, string][] = [
      ["Everything is posted to the books", "Money overview", "/money"],
      ["No draft journals are waiting", "Journals", "/money/journals"],
      ["Adviser settings are confirmed", "Books", "/money/books"],
      ["Opening balances are posted", "Opening balances", "/money/books/opening?id=co-sg"],
    ];
    for (const [label, link, href] of expected) {
      const li = await row(label);
      expect(pillOf(li), label).toBe("To do");
      expect(within(li).getByRole("link", { name: link })).toHaveAttribute("href", href);
    }
    expect(closeButton()).toBeDisabled();
    expect(screen.queryByText("Nothing stops this period from closing.")).toBeNull();
  });

  it("December SG: the order row links to Periods; the not-ended row has no link", async () => {
    page(SG_DEC);
    await checklist();
    const order = await row("Earlier months are closed");
    expect(within(order).getByText(`Close ${SG_NOV} first; it is still open.`)).toBeInTheDocument();
    expect(within(order).getByRole("link", { name: "Periods" })).toHaveAttribute("href", "/money/periods");
    const ended = await row("The month has ended");
    expect(within(ended).getByText(`${SG_DEC} has not ended; it ends on 2026-12-31.`)).toBeInTheDocument();
    expect(within(ended).queryByRole("link")).toBeNull();
  });

  it("the exceptions row lists each exception with a link to its source and its reason", async () => {
    await readyInNov();
    await sessionRepo.update("ses-seed-13", { openedAt: "2026-11-20T04:30:00.000Z", closedAt: "2026-11-20T15:30:00.000Z" });
    page(IN_NOV);
    const li = await row("No posting exceptions are open");
    expect(pillOf(li)).toBe("To do");
    expect(within(li).getByText("1 posting exception is still open.")).toBeInTheDocument();
    expect(within(li).getByRole("link", { name: "Till close ses-seed-13" })).toHaveAttribute("href", "/selling/till-sessions/view?id=ses-seed-13");
    expect(within(li).getByText(/cash is below the float/)).toBeInTheDocument();
    expect(closeButton()).toBeDisabled();
  });
});

describe("AC1 / R3.4 Close period is enabled only when every row is Done", () => {
  it("one To do row (opening) is enough to keep Close period disabled", async () => {
    await postAll();
    page(IN_NOV);
    await checklist();
    expect((await rows()).filter((li) => pillOf(li) === "To do")).toHaveLength(1);
    expect(closeButton()).toBeDisabled();
    expect(screen.queryByText("Nothing stops this period from closing.")).toBeNull();
  });

  it("all seven Done: the sentence shows and Close period is enabled", async () => {
    await readyInNov();
    page(IN_NOV);
    expect(await screen.findByText("Nothing stops this period from closing.")).toBeInTheDocument();
    expect(closeButton()).toBeEnabled();
  });

  it("Check again re-reads: an opening posted elsewhere turns the row Done and enables Close", async () => {
    await postAll();
    page(IN_NOV);
    await checklist();
    expect(closeButton()).toBeDisabled();
    await openBook("co-in"); // posted in another tab: the page does not know yet
    expect(pillOf(await row("Opening balances are posted"))).toBe("To do");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(async () => expect(pillOf(await row("Opening balances are posted"))).toBe("Done"));
    expect(closeButton()).toBeEnabled();
    expect(screen.getByText("Nothing stops this period from closing.")).toBeInTheDocument();
  });

  it("Check again also notices a reversed opening journal: the row goes back to To do and Close is disabled", async () => {
    await readyInNov();
    page(IN_NOV);
    expect(await screen.findByText("Nothing stops this period from closing.")).toBeInTheDocument();
    const all = (await journalRepo.list({ pageSize: 10_000 })).items;
    const opening = all.find((j) => j.companyId === "co-in" && j.source !== "manual" && j.source.type === OPENING_SOURCE)!;
    const rev = reverseJournal(opening, "2026-12-02", "usr-farah", "redo", all, AT);
    if (!rev.ok) throw new Error(rev.error);
    expect((await postJournals([rev.patch.journal], finance)).ok).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(async () => expect(pillOf(await row("Opening balances are posted"))).toBe("To do"));
    expect(closeButton()).toBeDisabled();
  });
});

describe("AC1 who can close", () => {
  it.each([
    ["usr-anil", "auditor"],
    ["usr-priya", "store manager"],
    ["usr-kabir", "designer"],
  ])("%s (%s) sees the checklist and Check again but no Close period button, even when every row is Done", async (userId) => {
    await readyInNov();
    page(IN_NOV, userId);
    expect(await screen.findByText("Nothing stops this period from closing.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close period" })).toBeNull();
  });

  it("the founder can close", async () => {
    await readyInNov();
    page(IN_NOV, "usr-sujith");
    await screen.findByText("Nothing stops this period from closing.");
    fireEvent.click(closeButton());
    await waitFor(async () => expect((await period(IN_NOV)).status).toBe("closed"));
    expect((await period(IN_NOV)).closedBy).toBe("usr-sujith");
  });
});

describe("AC1 closing from the page", () => {
  it("a double click closes once: one write, one toast, no refusal shown; the page turns to the closed view naming Farah Khan", async () => {
    await readyInNov();
    page(IN_NOV);
    await screen.findByText("Nothing stops this period from closing.");
    const update = vi.spyOn(periodRepo, "update");
    try {
      const go = closeButton();
      fireEvent.click(go);
      fireEvent.click(go);
      expect(await screen.findByText(`Closed by Farah Khan, ${formatDate(AT)}`)).toBeInTheDocument();
      await waitFor(() => expect(toast).toHaveBeenCalledWith(`${IN_NOV} is closed.`));
      expect(update).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Closed", { exact: true })).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Close checklist" })).toBeNull();
      expect(await period(IN_NOV)).toMatchObject({ status: "closed", closedBy: "usr-farah", closedAt: AT });
    } finally {
      update.mockRestore();
    }
  });

  it("a race: a draft saved elsewhere after the page loaded is refused in an alert and nothing is saved", async () => {
    await readyInNov();
    page(IN_NOV);
    await screen.findByText("Nothing stops this period from closing.");
    await draftIn("co-in", "2026-11-15");
    const update = vi.spyOn(periodRepo, "update");
    try {
      fireEvent.click(closeButton());
      expect(await screen.findByRole("alert")).toHaveTextContent("1 draft journal is still unposted.");
      expect(update).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
      expect((await period(IN_NOV)).status).toBe("open");
    } finally {
      update.mockRestore();
    }
  });

  it("a race: the opening journal reversed elsewhere is refused with the E9.4 sentence", async () => {
    await readyInNov();
    page(IN_NOV);
    await screen.findByText("Nothing stops this period from closing.");
    const all = (await journalRepo.list({ pageSize: 10_000 })).items;
    const opening = all.find((j) => j.companyId === "co-in" && j.source !== "manual" && j.source.type === OPENING_SOURCE)!;
    const rev = reverseJournal(opening, "2026-12-02", "usr-farah", "redo", all, AT);
    if (!rev.ok) throw new Error(rev.error);
    expect((await postJournals([rev.patch.journal], finance)).ok).toBe(true);
    fireEvent.click(closeButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("The opening balances are not posted yet.");
    expect((await period(IN_NOV)).status).toBe("open");
  });

  it("a race: the month closed in another tab shows 'already closed' and writes nothing more", async () => {
    await readyInNov();
    page(IN_NOV);
    await screen.findByText("Nothing stops this period from closing.");
    await mustOk(closePeriod(IN_NOV, finance));
    const update = vi.spyOn(periodRepo, "update");
    try {
      fireEvent.click(closeButton());
      expect(await screen.findByRole("alert")).toHaveTextContent(`${IN_NOV} is already closed.`);
      expect(update).not.toHaveBeenCalled();
    } finally {
      update.mockRestore();
    }
  });
});

describe("AC1 a closed period", () => {
  it.each([
    ["usr-sujith", 1],
    ["usr-farah", 0],
    ["usr-anil", 0],
  ])("%s sees 'Closed by Farah Khan, <date>' (a name, not the id), no checklist and %i Reopen buttons", async (userId, reopen) => {
    const oct = await period(IN_OCT);
    page(IN_OCT, userId);
    expect(await screen.findByText(`Closed by Farah Khan, ${formatDate(oct.closedAt!)}`)).toBeInTheDocument();
    expect(screen.queryByText(/usr-farah/)).toBeNull();
    expect(screen.getByText("Closed", { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Close checklist" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close period" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: "Reopen" })).toHaveLength(reopen);
  });
});

describe("AC3 an unknown period id", () => {
  it.each(["co-in-2026-99", "co-sg-2099-01"])("%s shows '<id> does not exist.' and Back to periods, and nothing to close", async (id) => {
    page(id, "usr-sujith");
    expect(await screen.findByText(`${id} does not exist.`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to periods" })).toHaveAttribute("href", "/money/periods");
    expect(screen.queryByRole("list", { name: "Close checklist" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close period" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
  });
});

describe("AC2 / AC4 links to the page", () => {
  it("recordHref('periods', id) is /money/periods/view?id=<id> and lands in the Money area", () => {
    expect(recordHref("periods", "co-in-2026-08")).toBe("/money/periods/view?id=co-in-2026-08");
    expect(recordHref("periods", "")).toBe("/money/periods/view?id=");
    expect(areaForPath(recordHref("periods", "co-in-2026-08"))?.area).toBe("money");
  });

  it("on the list an open row's Checklist link goes to its page; a closed row has Reopen and no Checklist link", async () => {
    as("usr-sujith", <Periods />);
    const open = (await screen.findByText(IN_NOV)).closest("tr")!;
    expect(within(open).getByRole("link", { name: "Checklist" })).toHaveAttribute("href", `/money/periods/view?id=${IN_NOV}`);
    expect(within(open).queryByRole("button", { name: "Reopen" })).toBeNull();
    const closed = screen.getByText(IN_OCT).closest("tr")!;
    expect(within(closed).queryByRole("link", { name: "Checklist" })).toBeNull();
    expect(within(closed).getByRole("button", { name: "Reopen" })).toBeInTheDocument();
  });
});
