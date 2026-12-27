import { reverseJournal, type Journal } from "@enzi/domain/finance/journal";
import type { OpeningRow } from "@enzi/domain/finance/opening";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { toast } from "@enzi/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";

import { BookDetail } from "../books/detail";
import { journalRepo, periodRepo, postJournals } from "../data";
import { postOpening } from "./data";
import { OpeningBalancesPage } from "./opening-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-19T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const balanced = [row("1100", "100"), row("3000", "", "100")];
const R15_FIRST = "Debits ₹12,50,000.00 and credits ₹13,00,000.00 differ by ₹50,000.00.";
const R15_SECOND = "Opening balances must balance.";
const POST = { name: "Post opening balances" } as const;
const PROBLEMS = { name: "Opening balance problems" } as const;

const as = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
// 27 accounts since 1200 (E25.4): 3000 and 3100 are on the second page of the 25-row table.
const turn = (to: "Next" | "Previous") => fireEvent.click(screen.getByRole("button", { name: to }));
const totals = () => screen.getByRole("group", { name: "Opening totals" });
const openings = async (companyId = "co-in") =>
  (await journalRepo.list({ pageSize: 1000 })).items.filter((j) => j.companyId === companyId && j.source !== "manual" && j.source.type === "opening-balance");
const reverse = async (j: Journal) => {
  const all = (await journalRepo.list({ pageSize: 1000 })).items;
  const rev = reverseJournal(j, "2026-11-02", "usr-farah", "redo", all, AT);
  if (!rev.ok) throw new Error(rev.error);
  const res = await postJournals([rev.patch.journal], finance);
  if (!res.ok) throw new Error(JSON.stringify(res.refusals));
};
const enterR1Example = async () => {
  await type("Debit 1100 Bank", "800000");
  await type("Debit 1300 Inventory finished goods", "450000");
  await type("Credit 2000 Trade payables", "300000");
  turn("Next");
  await type("Credit 3000 Share capital", "1000000");
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Opening balances page: live totals (AC1)", () => {
  it("starts at zero and shows Difference ₹0.00 when the entry balances", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await screen.findByLabelText("Debit 1100 Bank");
    expect(totals()).toHaveTextContent("Total debits ₹0.00");
    expect(totals()).toHaveTextContent("Difference ₹0.00");
    await type("Debit 1100 Bank", "1250");
    turn("Next");
    await type("Credit 3000 Share capital", "1250.00");
    expect(totals()).toHaveTextContent("Total debits ₹1,250.00");
    expect(totals()).toHaveTextContent("Total credits ₹1,250.00");
    expect(totals()).toHaveTextContent("Difference ₹0.00");
  });

  it("counts blank and invalid text as zero, never NaN, and trims spaces", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "  100.5 ");
    await type("Debit 1300 Inventory finished goods", "12a");
    await type("Debit 2000 Trade payables", "1.234");
    await type("Credit 2000 Trade payables", "-5");
    turn("Next");
    await type("Credit 3000 Share capital", "1e3");
    await type("Credit 3100 Retained earnings", "");
    expect(totals()).not.toHaveTextContent("NaN");
    expect(totals()).toHaveTextContent("Total debits ₹100.50");
    expect(totals()).toHaveTextContent("Total credits ₹0.00");
    expect(totals()).toHaveTextContent("Difference ₹100.50");
  });

  it("adds decimals exactly (0.1 + 0.2 = ₹0.30) and shows a credit-heavy difference as positive", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "0.1");
    await type("Debit 1300 Inventory finished goods", "0.2");
    turn("Next");
    await type("Credit 3000 Share capital", "1");
    expect(totals()).toHaveTextContent("Total debits ₹0.30");
    expect(totals()).toHaveTextContent("Difference ₹0.70");
    expect(totals()).not.toHaveTextContent("-");
  });

  it("survives a very long digit string without crashing the page", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "100000000000000");
    expect(screen.getByRole("group", { name: "Opening totals" })).not.toHaveTextContent("NaN");
    expect(screen.getByRole("button", POST)).toBeInTheDocument();
  });

  it("uses S$ and SGD for the Singapore book", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-sg" />);
    expect(await screen.findByText(/^ENZI Singapore · SGD · dated \d{1,2} [A-Z][a-z]{2} \d{4}, the first day of the books\.$/)).toBeInTheDocument();
    await type("Debit 1100 Bank", "1200");
    expect(totals()).toHaveTextContent("Total debits S$1,200.00");
    expect(totals()).toHaveTextContent("Difference S$1,200.00");
    expect(totals()).not.toHaveTextContent("₹");
  });
});

describe("Opening balances page: form layout (AC1)", () => {
  it("shows the header, back link, input ids and every opening account across two pages of 25", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByText("ENZI India · INR · dated 1 Nov 2026, the first day of the books.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Opening balances" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to book/ })).toHaveAttribute("href", "/money/books/view?id=co-in");
    expect(screen.getByLabelText("Debit 1100 Bank")).toHaveAttribute("id", "ob-dr-1100");
    expect(screen.getByLabelText("Credit 1100 Bank")).toHaveAttribute("id", "ob-cr-1100");
    const table = screen.getByRole("table", { name: "Opening balances" });
    // 1330 Work in progress (E18.2) and 2170 TDS payable (E20.2) joined the form, then 1200 Trade receivables (E25.4): 27 accounts,
    // so 3000 and 3100 sit on page 2 of the default 25-row page.
    expect(within(table).getAllByLabelText(/^Debit /)).toHaveLength(25);
    expect(within(table).getAllByLabelText(/^Credit /)).toHaveLength(25);
    expect(within(table).getByLabelText("Debit 1200 Trade receivables")).toHaveAttribute("id", "ob-dr-1200");
    expect(within(table).getByLabelText("Debit 1330 Work in progress")).toHaveAttribute("id", "ob-dr-1330");
    expect(within(table).getByLabelText("Credit 2170 TDS payable")).toHaveAttribute("id", "ob-cr-2170");
    expect(within(table).queryByLabelText("Debit 3000 Share capital")).not.toBeInTheDocument();
    expect(within(table).queryByLabelText("Debit 3100 Retained earnings")).not.toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(within(table).getAllByLabelText(/^Debit /)).toHaveLength(2);
    expect(within(table).getByLabelText("Debit 3000 Share capital")).toHaveAttribute("id", "ob-dr-3000");
    expect(within(table).getByLabelText("Debit 3100 Retained earnings")).toHaveAttribute("id", "ob-dr-3100");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });
});

describe("Opening balances page: problems list", () => {
  it("shows no problems before Post is clicked, even with bad text", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "12a");
    expect(screen.queryByRole("alert", PROBLEMS)).not.toBeInTheDocument();
  });

  it("refuses the R1 example with the R1.5 sentence, keeping amounts unsplit, then posts 5 lines (AC2)", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await enterR1Example();
    expect(totals()).toHaveTextContent("Total debits ₹12,50,000.00");
    expect(totals()).toHaveTextContent("Total credits ₹13,00,000.00");
    expect(totals()).toHaveTextContent("Difference ₹50,000.00");
    fireEvent.click(screen.getByRole("button", POST));
    const alert = await screen.findByRole("alert", PROBLEMS);
    expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual([R15_FIRST, R15_SECOND]);
    expect(await openings()).toHaveLength(0);

    // 3100 is on page 2 with 3000; the page-1 amounts must still count.
    await type("Debit 3100 Retained earnings", "50000");
    expect(totals()).toHaveTextContent("Difference ₹0.00");
    fireEvent.click(screen.getByRole("button", POST));
    const posted = await screen.findByRole("table", { name: "Posted opening balances" });
    const bodyRows = within(posted).getAllByRole("row").slice(1);
    expect(bodyRows).toHaveLength(5);
    expect(bodyRows.map((r) => r.textContent?.slice(0, 4))).toEqual(["1100", "1300", "2000", "3000", "3100"]);
    expect(screen.queryByRole("alert", PROBLEMS)).not.toBeInTheDocument();
    const [j] = await openings();
    expect(j).toMatchObject({ date: "2026-11-01", memo: "Opening balances" });
    expect(toast).toHaveBeenCalledWith(`Opening balances posted as ${j!.number}.`);
  });

  it("lists several bad rows each in its own item, in code order", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await screen.findByLabelText("Debit 1100 Bank");
    turn("Next");
    await type("Credit 3000 Share capital", "abc");
    turn("Previous");
    await type("Debit 1100 Bank", "100");
    await type("Credit 1100 Bank", "100");
    await type("Debit 2000 Trade payables", "1.234");
    fireEvent.click(screen.getByRole("button", POST));
    const alert = await screen.findByRole("alert", PROBLEMS);
    expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "1100 Bank: enter a debit or a credit, not both.",
      "2000 Trade payables: enter an amount like 50000 or 50000.50.",
      "3000 Share capital: enter an amount like 50000 or 50000.50.",
    ]);
  });

  it("replaces the old problems on the next refusal instead of adding to them", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await screen.findByLabelText("Debit 1100 Bank");
    fireEvent.click(screen.getByRole("button", POST));
    let alert = await screen.findByRole("alert", PROBLEMS);
    expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Enter at least one opening balance."]);
    await type("Debit 1100 Bank", "12a");
    fireEvent.click(screen.getByRole("button", POST));
    alert = await screen.findByRole("alert", PROBLEMS);
    await vi.waitFor(() =>
      expect(within(alert).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1100 Bank: enter an amount like 50000 or 50000.50."]),
    );
  });

  it("posts once on a double click of Post", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "100");
    turn("Next");
    await type("Credit 3000 Share capital", "100");
    const button = screen.getByRole("button", POST);
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole("table", { name: "Posted opening balances" });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(await openings()).toHaveLength(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert", PROBLEMS)).not.toBeInTheDocument();
  });
});

describe("Opening balances page: posted view (AC1, AC3)", () => {
  it("opens on the posted view when a journal is already posted: link, date, hint, no form", async () => {
    await postOpening("co-in", balanced, finance);
    const [j] = await openings();
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    const table = await screen.findByRole("table", { name: "Posted opening balances" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Account", "Debit", "Credit"]);
    expect(screen.getByText(/Posted as/)).toHaveTextContent(`Posted as ${j!.number} on 1 Nov 2026.`);
    expect(screen.getByRole("link", { name: j!.number })).toHaveAttribute("href", recordHref("journals", j!.number));
    expect(screen.getByText("To change them, reverse that journal, then enter them again.")).toBeInTheDocument();
    expect(screen.queryByRole("button", POST)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the posted view, not the no-permission sentence, to a reader without money.post", async () => {
    await postOpening("co-in", balanced, finance);
    as("usr-priya", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByRole("table", { name: "Posted opening balances" })).toBeInTheDocument();
    expect(screen.queryByText("Only finance or the founder can post opening balances.")).not.toBeInTheDocument();
  });

  it("opens the form again after the opening journal is reversed", async () => {
    await postOpening("co-in", balanced, finance);
    await reverse((await openings())[0]!);
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByLabelText("Debit 1100 Bank")).toHaveValue("");
    expect(screen.queryByRole("table", { name: "Posted opening balances" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", POST)).toBeEnabled();
  });
});

describe("Opening balances page: other states", () => {
  it("shows a store user the no-permission sentence and no inputs", async () => {
    as("usr-priya", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByText("Only finance or the founder can post opening balances.")).toBeInTheDocument();
    expect(screen.getByText("ENZI India · INR · dated 1 Nov 2026, the first day of the books.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", POST)).not.toBeInTheDocument();
  });

  it("shows the no-go-live sentence and no table when every period is closed", async () => {
    for (const p of (await periodRepo.list({ pageSize: 1000 })).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByText("This book has no open period, so opening balances have no date.")).toBeInTheDocument();
    expect(screen.getByText("ENZI India · INR")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", POST)).not.toBeInTheDocument();
  });

  it("shows the not-found state for an unknown company id", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-nope" />);
    expect(await screen.findByText("We could not find that book.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", POST)).not.toBeInTheDocument();
  });
});

describe("Book detail link (AC1)", () => {
  it("shows Opening balances to a Money reader without money.post, with no Edit chart", async () => {
    as("usr-anil", <BookDetail id="co-sg" />);
    expect(await screen.findByRole("link", { name: "Opening balances" })).toHaveAttribute("href", "/money/books/opening?id=co-sg");
    expect(screen.queryByRole("link", { name: "Edit chart" })).not.toBeInTheDocument();
  });

  it("shows both links to finance", async () => {
    as("usr-farah", <BookDetail id="co-in" />);
    expect(await screen.findByRole("link", { name: "Opening balances" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit chart" })).toHaveAttribute("href", "/money/books/chart");
  });
});
