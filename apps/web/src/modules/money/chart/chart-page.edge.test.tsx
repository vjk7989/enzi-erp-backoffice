// E8.6 edges: chart of accounts screen - add, edit, retire, bring back, permissions, tree, links.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { activityRepo } from "@/src/data/activity";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { toast } from "@enzi/ui";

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
const show = async (text: string) => {
  fireEvent.change(await screen.findByRole("searchbox"), { target: { value: text } });
};
const all = async () => (await accountRepo.list({ pageSize: 1000 })).items;
const find = async (code: string) => (await all()).find((a) => a.code === code);
const lines = async () => (await activityRepo.list({ pageSize: 1000 })).items;
const retireIn = async (code: string) => {
  const r = await find(code);
  await accountRepo.update(r!.id, { status: "retired" });
};

let seq = 0;
const post = (account: string, debit: number, companyId = "co-in") => {
  seq += 1;
  const [cc, period] = companyId === "co-sg" ? ["SG", "co-sg-2026-08"] : ["IN", "co-in-2026-08"];
  return journalRepo.create({
    number: `JE-${cc}-2627-${String(seq).padStart(6, "0")}`,
    companyId,
    date: "2026-11-10",
    periodId: period,
    source: "manual",
    memo: "t",
    lines:
      debit >= 0
        ? [{ account, debit, credit: 0 }, { account: "1100", debit: 0, credit: debit }]
        : [{ account, debit: 0, credit: -debit }, { account: "1100", debit: -debit, credit: 0 }],
    by: "usr-farah",
    at: "2026-12-14T10:00:00.000Z",
  });
};

const openAdd = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
  return screen.findByRole("dialog");
};
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const optionsOf = async (label: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  return names;
};
const fill = (code: string | null, name: string) => {
  if (code !== null) fireEvent.change(screen.getByLabelText("Code"), { target: { value: code } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
};
const submit = (dialog: HTMLElement, label = "Add account") => fireEvent.click(within(dialog).getByRole("button", { name: label }));
const retire = async (label: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `Retire ${label}` }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Retire" }));
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Add account (AC2, AC7)", () => {
  it("changing the type swaps the sub-type list and clears a stale sub-type and heading", async () => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveTextContent("Expense");
    expect(screen.getByRole("combobox", { name: "Sub-type" })).toHaveTextContent("Operating expense");
    expect(await optionsOf("Sub-type")).toEqual(["Cost of sales", "Price variance", "Operating expense", "Exchange loss"]);
    await pick("Heading", "6300 Store running costs");
    expect(screen.getByRole("combobox", { name: "Heading" })).toHaveTextContent("6300 Store running costs");
    await pick("Sub-type", "Exchange loss");
    expect(screen.getByRole("combobox", { name: "Heading" })).toHaveTextContent("No heading");
    await pick("Type", "Income");
    expect(screen.getByRole("combobox", { name: "Sub-type" })).toHaveTextContent("Sales");
    expect(screen.getByRole("combobox", { name: "Sub-type" })).not.toHaveTextContent("Exchange loss");
    expect(await optionsOf("Sub-type")).toEqual(["Sales", "Sales returns", "Other income", "Exchange gain"]);
    await pick("Type", "Liability");
    expect(await optionsOf("Sub-type")).toEqual(["Payable", "Tax", "Other current liability", "Long-term liability"]);
    expect(within(dialog).getByRole("combobox", { name: "Sub-type" })).toHaveTextContent("Payable");
  });

  it("the heading list holds only active, unposted, top-level founder accounts of the same type and sub-type", async () => {
    await accountRepo.create({ code: "1500", name: "Deposits", type: "asset", subType: "current-asset", status: "active" });
    await accountRepo.create({ code: "6700", name: "Old heading", type: "expense", subType: "operating-expense", status: "retired" });
    await post("6500", 100);
    as("usr-farah", <ChartPage />);
    await rowOf("1100");
    await openAdd();
    await waitFor(async () => expect(await optionsOf("Heading")).toEqual(["No heading", "6300 Store running costs", "6400 Selling and marketing"]));
    await pick("Sub-type", "Cost of sales");
    expect(await optionsOf("Heading")).toEqual(["No heading"]);
    await pick("Type", "Asset");
    expect(await optionsOf("Heading")).toEqual(["No heading"]);
    await pick("Sub-type", "Other current asset");
    expect(await optionsOf("Heading")).toEqual(["No heading", "1500 Deposits"]);
  });

  it.each([
    ["system", "1100", "Asset", "Cash and bank"],
    ["new system (E25.4)", "6600", "Expense", "Operating expense"],
    ["founder", "6500", "Expense", "Operating expense"],
  ])("a code clash with a %s code shows the accountProblem sentence and saves nothing", async (_k, code, type, sub) => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    await pick("Type", type);
    await pick("Sub-type", sub);
    fill(code, "Clash");
    submit(dialog);
    expect(await within(dialog).findByText(`Code ${code} is already in the chart.`)).toBeInTheDocument();
    expect(await all()).toHaveLength(53);
    expect(await lines()).toHaveLength(0);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    ["1340", "Expense", "The code of expense accounts starts with 5, 6, 7 or 8."],
    ["6340", "Asset", "The code of asset accounts starts with 1."],
    ["634", "Expense", "The code is four digits."],
    ["63a0", "Expense", "The code is four digits."],
    ["", "Expense", "The code is four digits."],
  ])("code %s as %s is refused with the exact sentence", async (code, type, sentence) => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    if (type !== "Expense") await pick("Type", type);
    fill(code, "Store security");
    submit(dialog);
    expect(await within(dialog).findByText(sentence)).toBeInTheDocument();
    expect(await all()).toHaveLength(53);
    expect(await lines()).toHaveLength(0);
  });

  it.each([
    ["61 letters", "x".repeat(61)],
    ["empty", ""],
    ["only spaces", "   "],
  ])("a name of %s is refused", async (_k, name) => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    fill("6340", name);
    submit(dialog);
    expect(await within(dialog).findByText("Enter a name of up to 60 letters.")).toBeInTheDocument();
    expect(await all()).toHaveLength(53);
    expect(await lines()).toHaveLength(0);
  });

  it("a name of exactly 60 letters (after trimming) is accepted", async () => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    fill("6340", ` ${"y".repeat(60)} `);
    submit(dialog);
    await waitFor(async () => expect((await find("6340"))?.name).toBe("y".repeat(60)));
  });

  it("a save writes exactly one record and one activity line with the exact wording", async () => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    fill("6340", "Store security");
    submit(dialog);
    await waitFor(async () => expect(await lines()).toHaveLength(1));
    const records = await all();
    expect(records).toHaveLength(54);
    const added = records.find((r) => r.code === "6340");
    expect(added).toMatchObject({ name: "Store security", type: "expense", subType: "operating-expense", status: "active" });
    expect(added?.parentId).toBeUndefined();
    expect(await lines()).toEqual([expect.objectContaining({ recordType: "money-account", recordId: added?.id, text: "Added account 6340 Store security" })]);
    expect(toast).toHaveBeenCalledWith("6340 Store security is saved.");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("Cancel saves nothing", async () => {
    as("usr-farah", <ChartPage />);
    const dialog = await openAdd();
    fill("6340", "Store security");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await all()).toHaveLength(53);
    expect(await lines()).toHaveLength(0);
  });
});

describe("Edit (AC3)", () => {
  it("a system account shows code, type and sub-type read-only and allows rename and heading", async () => {
    as("usr-farah", <ChartPage />);
    await show("6000");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6000 Loyalty points expense" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("textbox", { name: "Code" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "Type" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "Sub-type" })).not.toBeInTheDocument();
    expect(within(dialog).getByText("6000")).toBeInTheDocument();
    expect(within(dialog).getByText("Expense")).toBeInTheDocument();
    expect(within(dialog).getByText("Operating expense")).toBeInTheDocument();
    expect(within(dialog).getAllByText("A system account: this cannot change.")).toHaveLength(3);
    fill(null, "Loyalty cost");
    await pick("Heading", "6500 Bank charges");
    submit(dialog, "Save changes");
    await waitFor(async () => expect((await find("6000"))?.name).toBe("Loyalty cost"));
    const saved = await find("6000");
    expect(saved).toMatchObject({ code: "6000", type: "expense", subType: "operating-expense", parentId: "acc-6500" });
    expect((await lines()).map((l) => l.text)).toEqual(["Edited account 6000 Loyalty cost"]);
  });

  it("a posted founder account shows 'Used in journals' on code, type and sub-type", async () => {
    await post("6500", 100);
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6500 Bank charges" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getAllByText("Used in journals")).toHaveLength(3));
    expect(within(dialog).queryByRole("textbox", { name: "Code" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "Type" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("combobox", { name: "Sub-type" })).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Name")).toBeEnabled();
  });

  it("an unposted founder account can change its code, keeping its id", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6500 Bank charges" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText("Used in journals")).not.toBeInTheDocument();
    fill("6510", "Bank charges");
    submit(dialog, "Save changes");
    await waitFor(async () => expect(await find("6510")).toBeDefined());
    expect((await find("6510"))?.id).toBe("acc-6500");
    expect(await find("6500")).toBeUndefined();
    expect(await all()).toHaveLength(53);
    expect((await lines()).map((l) => l.text)).toEqual(["Edited account 6510 Bank charges"]);
  });

  it("an unposted founder account cannot take a system code", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6500 Bank charges" }));
    const dialog = await screen.findByRole("dialog");
    fill("6100", "Bank charges");
    submit(dialog, "Save changes");
    expect(await within(dialog).findByText("Code 6100 is already in the chart.")).toBeInTheDocument();
    expect((await find("6500"))?.id).toBe("acc-6500");
    expect(await lines()).toHaveLength(0);
  });

  it("a rename is logged with the new name", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6500 Bank charges" }));
    const dialog = await screen.findByRole("dialog");
    fill(null, "Bank fees");
    submit(dialog, "Save changes");
    await waitFor(async () => expect((await find("6500"))?.name).toBe("Bank fees"));
    expect(await lines()).toEqual([expect.objectContaining({ recordId: "acc-6500", text: "Edited account 6500 Bank fees" })]);
    expect(await all()).toHaveLength(53);
  });

  it("a heading with children cannot change its sub-type (child sentence) or go under another heading", async () => {
    as("usr-farah", <ChartPage />);
    await show("6300");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6300 Store running costs" }));
    const dialog = await screen.findByRole("dialog");
    expect(await optionsOf("Heading")).not.toContain("6300 Store running costs");
    await pick("Heading", "6400 Selling and marketing");
    submit(dialog, "Save changes");
    expect(await within(dialog).findByText("6300 Store running costs has accounts under it, so it cannot go under a heading.")).toBeInTheDocument();
    await pick("Sub-type", "Cost of sales");
    submit(dialog, "Save changes");
    expect(await within(dialog).findByText("6310 Store rent must keep the type and sub-type of its heading 6300 Store running costs.")).toBeInTheDocument();
    expect(await find("6300")).toMatchObject({ subType: "operating-expense" });
    expect((await find("6300"))?.parentId).toBeUndefined();
    expect(await lines()).toHaveLength(0);
  });

  it("a system account without a saved record shows no Edit or Retire", async () => {
    await accountRepo.remove("acc-6100");
    as("usr-farah", <ChartPage />);
    await show("6100");
    const row = await rowOf("6100");
    expect(within(row).getByText("Gateway fees")).toBeInTheDocument();
    expect(within(row).getByText("System")).toBeInTheDocument();
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Retire and bring back (AC4, AC7)", () => {
  it("1100 is refused as a system account; nothing changes or is logged", async () => {
    as("usr-farah", <ChartPage />);
    await show("1100");
    await retire("1100 Bank");
    expect(await screen.findByRole("alert")).toHaveTextContent("1100 Bank is a system account and cannot be retired.");
    expect((await find("1100"))?.status).toBe("active");
    expect(await lines()).toHaveLength(0);
  });

  it("6300 is refused while one child is still active", async () => {
    await retireIn("6310");
    await retireIn("6320");
    as("usr-farah", <ChartPage />);
    await show("6300");
    await retire("6300 Store running costs");
    expect(await screen.findByRole("alert")).toHaveTextContent("6300 Store running costs still has active accounts under it. Retire them first.");
    expect((await find("6300"))?.status).toBe("active");
    expect(await lines()).toHaveLength(0);
  });

  it("6300 retires once all its children are retired, and is logged", async () => {
    await retireIn("6310");
    await retireIn("6320");
    await retireIn("6330");
    as("usr-farah", <ChartPage />);
    await show("6300");
    await retire("6300 Store running costs");
    await waitFor(async () => expect((await find("6300"))?.status).toBe("retired"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await lines()).toEqual([expect.objectContaining({ recordId: "acc-6300", text: "Retired account 6300 Store running costs" })]);
    expect(within(await rowOf("6300")).getByText("Retired")).toBeInTheDocument();
  });

  it("a founder account with a rupee balance is refused naming the company", async () => {
    await post("6500", 12_345_678);
    as("usr-farah", <ChartPage />);
    await show("6500");
    await retire("6500 Bank charges");
    expect(await screen.findByRole("alert")).toHaveTextContent("6500 Bank charges still has a balance of ₹1,23,456.78 in ENZI India. Move it first.");
    expect((await find("6500"))?.status).toBe("active");
    expect(await lines()).toHaveLength(0);
  });

  it("a founder account with an SGD balance is refused in S$ naming ENZI Singapore", async () => {
    await post("6500", 123_456, "co-sg");
    as("usr-farah", <ChartPage />);
    await show("6500");
    await retire("6500 Bank charges");
    expect(await screen.findByRole("alert")).toHaveTextContent("6500 Bank charges still has a balance of S$1,234.56 in ENZI Singapore. Move it first.");
    expect((await find("6500"))?.status).toBe("active");
  });

  it("a credit (negative) balance is refused with the absolute amount", async () => {
    await post("6500", -250);
    as("usr-farah", <ChartPage />);
    await show("6500");
    await retire("6500 Bank charges");
    expect(await screen.findByRole("alert")).toHaveTextContent("6500 Bank charges still has a balance of ₹2.50 in ENZI India. Move it first.");
  });

  it("a balance that nets to zero does not block retiring", async () => {
    await post("6500", 700);
    await post("6500", -700);
    as("usr-farah", <ChartPage />);
    await show("6500");
    await retire("6500 Bank charges");
    await waitFor(async () => expect((await find("6500"))?.status).toBe("retired"));
  });

  it("cancelling the confirm retires nothing", async () => {
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Retire 6500 Bank charges" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect((await find("6500"))?.status).toBe("active");
    expect(await lines()).toHaveLength(0);
  });

  it("bring back is one click (no confirm) and logged", async () => {
    await retireIn("6500");
    as("usr-farah", <ChartPage />);
    await show("6500");
    fireEvent.click(await screen.findByRole("button", { name: "Bring back 6500 Bank charges" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(async () => expect((await find("6500"))?.status).toBe("active"));
    expect(await lines()).toEqual([expect.objectContaining({ recordId: "acc-6500", text: "Brought back account 6500 Bank charges" })]);
    expect(await screen.findByRole("button", { name: "Retire 6500 Bank charges" })).toBeInTheDocument();
  });

  it("a child cannot be brought back under a retired heading", async () => {
    await retireIn("6410");
    await retireIn("6420");
    await retireIn("6400");
    as("usr-farah", <ChartPage />);
    await show("6410");
    fireEvent.click(await screen.findByRole("button", { name: "Bring back 6410 Marketing" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("6400 Selling and marketing is retired; bring it back first.");
    expect((await find("6410"))?.status).toBe("retired");
    expect(await lines()).toHaveLength(0);
  });
});

describe("Permissions (AC5, AC6)", () => {
  it("without money.post there is no Add, Edit, Retire, Bring back or Actions column", async () => {
    await retireIn("6500");
    as("usr-anil", <ChartPage />);
    await rowOf("1100");
    await show("6500");
    await rowOf("6500");
    expect(screen.queryByRole("button", { name: "Add account" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Edit|Retire|Bring back) / })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Actions" })).not.toBeInTheDocument();
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
  });

  it("without money.post the books detail card has no Edit chart link", async () => {
    as("usr-anil", <BookDetail id="co-in" />);
    await screen.findByRole("table", { name: "Chart of accounts" });
    expect(screen.queryByRole("link", { name: /chart/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit|add|retire/i })).not.toBeInTheDocument();
  });

  it("the founder (money.post) manages the chart", async () => {
    as("usr-sujith", <ChartPage />);
    expect(await screen.findByRole("button", { name: "Add account" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit 1100 Bank" })).toBeInTheDocument();
    expect(screen.queryByText("You can view this but not change it.")).not.toBeInTheDocument();
  });
});

describe("Tree, pills and links (AC1, AC5)", () => {
  const codesOnPage = () => screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent ?? "");

  it("children sit under their heading and only the 45 system accounts carry the System pill", async () => {
    await accountRepo.update("acc-6000", { parentId: "acc-6500" });
    as("usr-farah", <ChartPage />);
    await rowOf("1100");
    const table = screen.getByRole("table", { name: "Chart of accounts" });
    // 53 rows are three pages of 25: the codes with the pill are read on each page.
    const withPill = () => within(table).queryAllByText("System").map((p) => p.closest("tr")!.querySelector("td")!.textContent);
    const order = codesOnPage();
    const system = withPill();
    for (const size of [25, 3]) {
      const first = codesOnPage()[0];
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      await waitFor(() => expect(codesOnPage()[0]).not.toBe(first));
      expect(codesOnPage()).toHaveLength(size);
      order.push(...codesOnPage());
      system.push(...withPill());
    }
    expect(order).toHaveLength(53);
    expect(new Set(order).size).toBe(53);
    expect(system).toHaveLength(45);
    for (const founder of ["6300", "6310", "6320", "6330", "6400", "6410", "6420", "6500"]) expect(system).not.toContain(founder);
    expect(order.slice(order.indexOf("6300"), order.indexOf("6300") + 4)).toEqual(["6300", "6310", "6320", "6330"]);
    expect(order.slice(order.indexOf("6500"), order.indexOf("6500") + 4)).toEqual(["6500", "6000", "6600", "6900"]);
    expect(within(await rowOf("6000")).getByText("6500 Bank charges")).toBeInTheDocument();
    expect(within(await rowOf("6000")).getByText("System")).toBeInTheDocument();
  });

  it("the page shows plain-word types and sub-types", async () => {
    as("usr-farah", <ChartPage />);
    await show("6310");
    const row = await rowOf("6310");
    expect(within(row).getByText("Expense")).toBeInTheDocument();
    expect(within(row).getByText("Operating expense")).toBeInTheDocument();
    expect(within(row).getByText("Active")).toBeInTheDocument();
    expect(within(row).queryByText("operating-expense")).not.toBeInTheDocument();
  });

  it.each([["usr-farah"], ["usr-anil"]])("the Books list links to /money/books/chart for %s", async (user) => {
    as(user, <BookList />);
    expect(await screen.findByRole("link", { name: "Chart of accounts" })).toHaveAttribute("href", "/money/books/chart");
  });

  it("the books detail card shows a retired founder account as Retired with its sub-type", async () => {
    await retireIn("6500");
    as("usr-farah", <BookDetail id="co-in" />);
    const table = await screen.findByRole("table", { name: "Chart of accounts" });
    // 6500 is row 51 of 53, so it is on the third page of 25.
    const next = within(table.parentElement!.parentElement!).getByRole("button", { name: "Next" });
    fireEvent.click(next);
    fireEvent.click(next);
    const row = (await within(table).findByText("6500", { selector: "td" })).closest("tr") as HTMLElement;
    expect(within(row).getByText("Retired")).toBeInTheDocument();
    expect(within(row).getByText("Operating expense")).toBeInTheDocument();
  });
});
