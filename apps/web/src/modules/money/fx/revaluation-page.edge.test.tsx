// E24.7 edges, AC 1, 2 and 4: the revaluation page. Clock at 5 January 2027, so November and December 2026 have ended.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import RoutePage from "@/app/(console)/money/fx/revaluation/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../../buying/invoices/data";
import { fxRepo } from "../../buying/masters";
import { journalRepo, periodRepo } from "../data";
import { closeCheck } from "../periods/data";
import { postNewEvents } from "../posting";
import { postRevaluation } from "./revaluation";
import { RevaluationPage } from "./revaluation-page";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useSearchParams: () => new URLSearchParams(nav.search) }));

const NOV = "co-sg-2026-08";
const DEC = "co-sg-2026-09";
const AT = "2027-01-05T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ALL = { pageSize: 10_000 } as const;

const page = (periodId?: string, userId = "usr-farah") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<RevaluationPage periodId={periodId} />, { wrapper: AppProviders });
};
const journals = async (): Promise<Journal[]> => (await journalRepo.list(ALL)).items;
const setStatus = (id: string, status: "open" | "closed") => periodRepo.update(id, { status });
const table = (name: string) => screen.findByRole("table", { name });
/** The body rows of a table as arrays of cell texts. */
const cells = async (name: string) =>
  within(await table(name)).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
const backHref = async () => (await screen.findByRole("link", { name: /^Back to/ })).getAttribute("href");
const openDialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Post revaluation" }));
  return screen.findByRole("dialog");
};
const press = (dialog: HTMLElement, name: string) => fireEvent.click(within(dialog).getByRole("button", { name }));

beforeEach(async () => {
  localStorage.clear();
  nav.search = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  expect((await postNewEvents(finance)).refusal).toBeUndefined();
});
afterEach(() => vi.useRealTimers());

describe("AC1 which month", () => {
  it.each([
    ["on December's last day", new Date(2026, 11, 31, 23, 59), "/money/periods"],
    ["the day after", new Date(2027, 0, 1, 0, 1), `/money/periods/view?id=${DEC}`],
  ])("with November closed, %s: December is the default only once it has ended", async (_name, now, href) => {
    await setStatus(NOV, "closed");
    vi.setSystemTime(now);
    page();
    expect(await backHref()).toBe(href);
    expect(screen.queryByText("No month to revalue.") !== null).toBe(href === "/money/periods");
  });

  it("the route reads ?period= and it wins over the default; without it the oldest open ended month shows", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    nav.search = `period=${DEC}`;
    const { unmount } = render(<RoutePage />, { wrapper: AppProviders });
    expect(await screen.findByText(`${DEC} · open foreign payables at 31 Dec`)).toBeInTheDocument();
    unmount();
    nav.search = "";
    render(<RoutePage />, { wrapper: AppProviders });
    expect(await screen.findByText(`${NOV} · open foreign payables at 30 Nov`)).toBeInTheDocument();
  });

  it.each([
    ["co-sg-2099-01", "co-sg-2099-01 does not exist."],
    ["co-in-2026-09", "Only the Singapore book is revalued."],
  ])("?period=%s shows only its sentence: no figures, nothing to post with", async (id, sentence) => {
    page(id);
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
    expect(screen.queryByText("Nothing to post.")).toBeNull();
  });
});

describe("AC1 figures", () => {
  it("one row per currency with every figure, and the documents that add up to them", async () => {
    page(DEC);
    const rows = await cells("Revaluation by currency");
    expect(within(await table("Revaluation by currency")).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Currency", "Owed", "Booked (SGD)", "Rate", "Rate date", "Value at month end", "Difference", "Already posted", "To post",
    ]);
    // USD 3990.00 booked at 1.34, valued at the 8 December rate 1.35.
    expect(rows.find((r) => r[0] === "USD")).toEqual(["USD", "3990.00", "5346.60", "1.35", "8 Dec", "5386.50", "39.90", "0.00", "39.90"]);
    // The EUR rate has not moved since 1 November: nothing to post for it.
    expect(rows.find((r) => r[0] === "EUR")).toEqual(["EUR", "11844.00", "17055.36", "1.44", "1 Nov", "17055.36", "0.00", "0.00", "0.00"]);
    const inr = rows.find((r) => r[0] === "INR")!;
    expect([inr[2], inr[4], inr[5], inr[6], inr[8]]).toEqual(["12775.49", "8 Dec", "12856.67", "81.18", "81.18"]);
    expect(rows).toHaveLength(3);

    const docs = await cells("Revalued documents");
    expect(docs.map((d) => d[0]).sort()).toEqual(["INV-000002", "INV-000004", "INV-000005", "INV-000009", "INV-000010"]);
    const usd = docs.find((d) => d[0] === "INV-000010")!;
    expect([usd[1], ...usd.slice(3)]).toEqual(["Supplier invoice", "3990.00 USD", "5346.60", "5386.50", "39.90"]);
    expect(usd[2]).not.toBe("");
  });

  it("after a run, a changed rate shows what is already posted and only the extra to post", async () => {
    expect((await postRevaluation(DEC, finance)).ok).toBe(true);
    await fxRepo.createWithId("fx-edge-usd", { from: "USD", to: "SGD", date: "2026-12-31", rate: 1.36 } as never);
    page(DEC);
    // 3990.00 x 1.36 = 5426.40, less 5346.60 booked = 79.80, of which 39.90 is posted.
    expect((await cells("Revaluation by currency")).find((r) => r[0] === "USD")).toEqual(["USD", "3990.00", "5346.60", "1.36", "31 Dec", "5426.40", "79.80", "39.90", "39.90"]);
    expect(screen.getByRole("button", { name: "Post revaluation" })).toBeEnabled();
  });

  it("a missing rate shows its sentence instead of figures, and the checklist row is To do with the same one", async () => {
    await fxRepo.remove("fx-EUR-SGD-20261101");
    const sentence = "Add the EUR→SGD rate for 2026-12-31.";
    page(DEC);
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
    expect((await closeCheck(DEC)).items.find((i) => i.key === "revaluation")).toMatchObject({ done: false, problems: [sentence] });
  });
});

describe("AC2 posting", () => {
  it("the dialog names both dates; Cancel writes nothing and leaves the button", async () => {
    const before = await journals();
    page(DEC);
    const dialog = await openDialog();
    expect(dialog).toHaveTextContent("dated 31 Dec and its reversal 1 Jan");
    press(dialog, "Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await journals()).toEqual(before);
    expect(screen.getByRole("button", { name: "Post revaluation" })).toBeEnabled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a double click posts one pair and links to exactly those two journals", async () => {
    const before = (await journals()).map((j) => j.number);
    page(DEC);
    const post = within(await openDialog()).getByRole("button", { name: "Post" });
    fireEvent.click(post);
    fireEvent.click(post);
    const links = await waitFor(() => {
      const found = within(screen.getByRole("status")).getAllByRole("link");
      expect(found).toHaveLength(2);
      return found;
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const written = (await journals()).filter((j) => !before.includes(j.number));
    expect(written.map((j) => j.date).sort()).toEqual(["2026-12-31", "2027-01-01"]);
    const [reval, back] = links.map((l) => written.find((j) => j.number === l.textContent)!);
    expect([reval!.date, back!.date, back!.reversalOf]).toEqual(["2026-12-31", "2027-01-01", reval!.number]);
    for (const l of links) expect(l).toHaveAttribute("href", `/money/journals/view?id=${l.textContent}`);
    expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
  });

  it("a refusal shows in the dialog and writes nothing; opening it again starts clean", async () => {
    const { id: _i, createdAt: _c, updatedAt: _u, ...invoice } = (await invoiceRepo.get("inv-000010"))!;
    await invoiceRepo.createWithId("inv-edge", { ...invoice, number: "INV-EDGE", status: "approved", invoiceDate: "2026-12-31" });
    const before = await journals();
    page(DEC);
    let dialog = await openDialog();
    press(dialog, "Post");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("1 source event is not posted yet; post new events first.");
    expect(await journals()).toEqual(before);
    expect(screen.queryByRole("status")).toBeNull();
    press(dialog, "Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    dialog = await openDialog();
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("a month already closed without a revaluation is refused by name and stays as it is", async () => {
    await setStatus(DEC, "closed");
    const before = await journals();
    page(DEC);
    const dialog = await openDialog();
    press(dialog, "Post");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${DEC} is closed`);
    expect(await journals()).toEqual(before);
  });

  it("\"Nothing to post.\" with no button: every difference 0, already posted, and that month closed", async () => {
    const nothing = async (id: string) => {
      const { unmount } = page(id);
      expect(await screen.findByText("Nothing to post.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
      unmount();
    };
    await nothing(NOV);
    expect((await postRevaluation(DEC, finance)).ok).toBe(true);
    await nothing(DEC);
    await setStatus(DEC, "closed");
    await nothing(DEC);
  });
});

describe("AC4 the auditor", () => {
  it("reads the same figures of a month that needs posting, without the button or \"Nothing to post.\"", async () => {
    page(DEC, "usr-anil");
    expect((await cells("Revaluation by currency")).map((r) => [r[0], r[8]])).toEqual([["EUR", "0.00"], ["INR", "81.18"], ["USD", "39.90"]]);
    expect(await cells("Revalued documents")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Post revaluation" })).toBeNull();
    expect(screen.queryByText("Nothing to post.")).toBeNull();
  });
});
