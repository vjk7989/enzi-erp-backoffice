import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { activityRepo } from "@/src/data/activity";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { BookDetail } from "../books/detail";
import { BookList } from "../books/list";
import { journalRepo } from "../data";
import { ChartPage } from "./chart-page";
import { accountRepo } from "./data";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const as = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const rowOf = async (code: string) => (await screen.findByText(code, { selector: "td" })).closest("tr") as HTMLElement;
/** The table pages by 25, so narrow it to the account first. */
const show = async (text: string) => {
  fireEvent.change(await screen.findByRole("searchbox"), { target: { value: text } });
};
const find = async (code: string) => (await accountRepo.list({ pageSize: 100 })).items.find((a) => a.code === code);

const post = (account: string, debit: number) =>
  journalRepo.create({
    number: "JE-IN-2627-000001",
    companyId: "co-in",
    date: "2026-11-10",
    periodId: "co-in-2026-08",
    source: "manual",
    memo: "t",
    lines: [{ account, debit, credit: 0 }, { account: "1100", debit: 0, credit: debit }],
    by: "usr-farah",
    at: "2026-12-14T10:00:00.000Z",
  });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Chart of accounts page", () => {
  it("shows plain-word columns, a System pill and children under their heading", async () => {
    as("usr-farah", <ChartPage />);
    expect(screen.getByText("Money")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Books/ })).toHaveAttribute("href", "/money/books");
    const bank = await rowOf("1100");
    expect(within(bank).getByText("Cash and bank")).toBeInTheDocument();
    expect(within(bank).getByText("Asset")).toBeInTheDocument();
    expect(within(bank).getByText("System")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "63" } });
    const codes = (await screen.findAllByRole("row")).map((r) => r.querySelector("td")?.textContent).filter(Boolean);
    expect(codes).toEqual(["6300", "6310", "6320", "6330"]);
    expect(within(await rowOf("6310")).getByText("6300 Store running costs")).toBeInTheDocument();
  });

  it("adds an account with one record and one activity line", async () => {
    as("usr-farah", <ChartPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "6340" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Store security" } });
    fireEvent.click(screen.getByRole("combobox", { name: "Heading" }));
    expect(await screen.findAllByRole("option")).toHaveLength(4);
    fireEvent.click(await screen.findByRole("option", { name: "6300 Store running costs" }));
    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(async () => expect(await find("6340")).toBeDefined());
    const added = await find("6340");
    expect(added).toMatchObject({ name: "Store security", type: "expense", subType: "operating-expense", parentId: (await find("6300"))?.id });
    const lines = (await activityRepo.list({ pageSize: 100 })).items.filter((a) => a.recordId === added?.id);
    expect(lines.map((l) => l.text)).toEqual(["Added account 6340 Store security"]);
  });

  it("filters sub-types by type and shows the accountProblem sentence for a code clash", async () => {
    as("usr-farah", <ChartPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Type" }));
    fireEvent.click(await screen.findByRole("option", { name: "Equity" }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Sub-type" }));
    expect(await screen.findAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    fireEvent.click(screen.getByRole("combobox", { name: "Type" }));
    fireEvent.click(await screen.findByRole("option", { name: "Expense" }));
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "6310" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Rent again" } });
    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    expect(await screen.findByText("Code 6310 is already in the chart.")).toBeInTheDocument();
    expect((await accountRepo.list({ pageSize: 100 })).total).toBe(50);
  });

  it("shows system code, type and sub-type read-only and lets the name change", async () => {
    as("usr-farah", <ChartPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit 1100 Bank" }));
    expect(within(await screen.findByRole("dialog")).getByText("Sub-type")).toBeInTheDocument();
    expect(screen.queryByLabelText("Code")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Type" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Main bank" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(async () => expect((await find("1100"))?.name).toBe("Main bank"));
  });

  it("locks a posted founder account with 'Used in journals'", async () => {
    await post("6310", 100);
    as("usr-farah", <ChartPage />);
    await show("6310");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6310 Store rent" }));
    expect((await screen.findAllByText("Used in journals")).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Code")).not.toBeInTheDocument();
  });

  it("excludes the account itself from its heading list", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6500 Bank charges" }));
    fireEvent.click(await screen.findByRole("combobox", { name: "Heading" }));
    expect(await screen.findByRole("option", { name: "6300 Store running costs" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "6500 Bank charges" })).not.toBeInTheDocument();
  });

  it("refuses to retire a system account, a heading with active children and an account with a balance", async () => {
    as("usr-farah", <ChartPage />);
    const retire = async (label: string) => {
      fireEvent.click(await screen.findByRole("button", { name: `Retire ${label}` }));
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Retire" }));
    };
    await show("1100");
    await retire("1100 Bank");
    expect(await screen.findByRole("alert")).toHaveTextContent("1100 Bank is a system account and cannot be retired.");
    await show("6300");
    await retire("6300 Store running costs");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("6300 Store running costs still has active accounts under it. Retire them first."));
    expect((await find("6300"))?.status).toBe("active");
  });

  it("refuses to retire an account with a balance, naming the company in rupees", async () => {
    await post("6310", 5_000_000);
    as("usr-farah", <ChartPage />);
    await show("6310");
    fireEvent.click(await screen.findByRole("button", { name: "Retire 6310 Store rent" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Retire" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("6310 Store rent still has a balance of ₹50,000.00 in ENZI India. Move it first.");
    expect((await find("6310"))?.status).toBe("active");
  });

  it("retires and brings back an account, logging both", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Retire 6500 Bank charges" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Retire" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bring back 6500 Bank charges" }));
    await waitFor(async () => expect((await activityRepo.list({ pageSize: 100 })).items).toHaveLength(2));
    const row = await find("6500");
    expect(row?.status).toBe("active");
    const texts = (await activityRepo.list({ pageSize: 100 })).items.filter((a) => a.recordId === row?.id).map((a) => a.text).sort();
    expect(texts).toEqual(["Brought back account 6500 Bank charges", "Retired account 6500 Bank charges"]);
  });

  it("is read-only without money.post", async () => {
    as("usr-anil", <ChartPage />);
    await rowOf("1100");
    expect(screen.queryByRole("button", { name: "Add account" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
  });
});

describe("books links to the chart", () => {
  it("the Books list links to the chart", async () => {
    as("usr-anil", <BookList />);
    expect(await screen.findByRole("link", { name: "Chart of accounts" })).toHaveAttribute("href", "/money/books/chart");
  });

  it("the book detail lists the live chart and offers Edit chart only with money.post", async () => {
    await accountRepo.create({ code: "6340", name: "Store security", type: "expense", subType: "operating-expense", status: "active" });
    const { unmount } = as("usr-farah", <BookDetail id="co-in" />);
    expect(await screen.findByRole("link", { name: "Edit chart" })).toHaveAttribute("href", "/money/books/chart");
    expect(screen.getAllByText("Cash and bank").length).toBeGreaterThan(0);
    expect(screen.getByText(/of 51/)).toBeInTheDocument();
    unmount();
    as("usr-anil", <BookDetail id="co-in" />);
    await screen.findByRole("heading", { level: 1, name: "ENZI India" });
    expect(screen.queryByRole("link", { name: "Edit chart" })).not.toBeInTheDocument();
  });
});
