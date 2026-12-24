import { Toaster } from "@enzi/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { areaForPath, nav } from "@/src/shell/nav";

import { fxRepo } from "../../buying/masters";
import { periodRepo } from "../data";
import { Periods } from "../periods/page";
import { RatesPage } from "./rates-page";

const as = (userId: string, ui = <RatesPage />) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<>{ui}<Toaster /></>, { wrapper: AppProviders });
};
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const rates = async () => (await fxRepo.list({ pageSize: 10_000 })).items;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
/** The cells of each body row, as text. */
const cells = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
const openAdd = async () => fireEvent.click(await screen.findByRole("button", { name: "Add rate" }));

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14, 12) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it("lists every rate newest first, whatever order they were added in", async () => {
  await fxRepo.create({ date: "2026-12-14", from: "CNY", to: "SGD", rate: 0.19 });
  await fxRepo.create({ date: "2026-11-15", from: "CNY", to: "SGD", rate: 0.18 });
  as("usr-farah");
  await screen.findByRole("button", { name: "Edit CNY to SGD on 2026-12-14" });
  const dates = cells().map((c) => c[0]!);
  expect(dates).toHaveLength((await rates()).length);
  expect(dates).toEqual([...dates].sort().reverse());
  expect(cells()[0]!.slice(0, 4)).toEqual(["2026-12-14", "CNY", "SGD", "0.19"]);
});

it("the currency filter matches either side, and All currencies brings the rest back", async () => {
  as("usr-anil");
  await screen.findByRole("table", { name: /rates$/ });
  const total = (await rates()).length;
  await waitFor(() => expect(cells()).toHaveLength(total));
  await pick("Currency", "SGD");
  const shown = cells();
  expect(shown).toHaveLength((await rates()).filter((r) => r.from === "SGD" || r.to === "SGD").length);
  expect(shown.some((c) => c[1] === "SGD")).toBe(true);
  expect(shown.some((c) => c[2] === "SGD")).toBe(true);
  expect(shown.every((c) => c[1] === "SGD" || c[2] === "SGD")).toBe(true);
  await pick("Currency", "All currencies");
  expect(cells()).toHaveLength(total);
});

it.each(["usr-anil", "usr-aditi"])("%s has no money.post: the list shows with nothing to change it", async (userId) => {
  as(userId);
  await screen.findAllByText("2026-12-08");
  expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Date", "From", "To", "Rate"]);
  expect(screen.queryByRole("button", { name: /Add rate|^Edit |^Delete / })).toBeNull();
});

it("a refused new rate stays in the dialog with everything that was typed", async () => {
  as("usr-farah");
  const before = await rates();
  await openAdd();
  await pick("From", "CNY");
  await pick("To", "SGD");
  type("Date", "2026-12-15");
  type("Rate", "0.19");
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("The date cannot be after today.");
  expect(screen.getByLabelText("Date")).toHaveValue("2026-12-15");
  expect(screen.getByLabelText("Rate")).toHaveValue("0.19");
  expect(screen.getByRole("combobox", { name: "From" })).toHaveTextContent("CNY");
  expect(screen.getByRole("combobox", { name: "To" })).toHaveTextContent("SGD");
  type("Date", "2026-10-31");
  save();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/2026-10-31 is closed/));
  expect(await rates()).toEqual(before);
});

it("an empty form, and a rate that is not a number, save nothing", async () => {
  as("usr-farah");
  const before = await rates();
  await openAdd();
  save();
  expect(await screen.findAllByText("Pick a currency", { selector: "p, [role=alert]" })).not.toHaveLength(0);
  expect(screen.getByText("Enter a rate")).toBeInTheDocument();
  await pick("From", "CNY");
  await pick("To", "SGD");
  for (const text of ["abc", "1,35", "1e999"]) {
    type("Rate", text);
    save();
    expect(await screen.findByText("Enter a number")).toBeInTheDocument();
    expect(screen.getByLabelText("Rate")).toHaveValue(text);
  }
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(await rates()).toEqual(before);
});

it("submitting the dialog twice stores one row", async () => {
  as("usr-farah");
  const total = (await rates()).length;
  await openAdd();
  await pick("From", "CNY");
  await pick("To", "SGD");
  type("Rate", "0.19");
  const form = screen.getByLabelText("Rate").closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await screen.findByRole("button", { name: "Edit CNY to SGD on 2026-12-14" });
  expect(await rates()).toHaveLength(total + 1);
});

it("a rate of a closed month: the edit is refused in the dialog, the delete says why and keeps the row", async () => {
  await periodRepo.update("co-in-2026-08", { status: "closed" });
  as("usr-farah");
  const before = await rates();
  fireEvent.click(await screen.findByRole("button", { name: "Edit USD to SGD on 2026-11-01" }));
  expect(screen.getByLabelText("Rate")).toHaveValue("1.33");
  type("Rate", "1.5");
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent(/closed for ENZI India/);
  expect(screen.getByLabelText("Rate")).toHaveValue("1.5");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  fireEvent.click(await screen.findByRole("button", { name: "Delete USD to SGD on 2026-11-01" }));
  fireEvent.click(await screen.findByRole("button", { name: "Delete rate" }));
  expect(await screen.findByText(/closed for ENZI India/)).toBeInTheDocument();
  expect(await rates()).toEqual(before);
});

it("delete asks first, names the rate, and backing out keeps it", async () => {
  as("usr-farah");
  const before = await rates();
  fireEvent.click(await screen.findByRole("button", { name: "Delete USD to SGD on 2026-12-08" }));
  const ask = await screen.findByRole("alertdialog", { name: "Delete the rate USD to SGD on 2026-12-08?" });
  expect(await rates()).toEqual(before);
  fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Delete rate" })).toBeNull());
  expect(await rates()).toEqual(before);
});

it("keeps the second page, and the filter, while a rate is typed in the dialog", async () => {
  for (let d = 2; d <= 30; d++) await fxRepo.create({ date: `2026-11-${String(d).padStart(2, "0")}`, from: "CNY", to: "SGD", rate: 0.19 });
  as("usr-farah");
  await screen.findByRole("button", { name: "Next" });
  await pick("Currency", "CNY");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled());
  const page2 = cells();
  expect(screen.getByText(/^26–32 of 32$/)).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: /^Edit / })[0]!);
  type("Rate", "0.2");
  type("Rate", "0.21");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(cells()).toEqual(page2);
  // A filter that leaves less than one page shows its rows, not an empty page.
  await pick("Currency", "EUR");
  await waitFor(() => expect(cells()).toHaveLength(7));
});

it.each(["usr-farah", "usr-anil"])("Periods links %s to the rates, and the menu has no new item", async (userId) => {
  as(userId, <Periods />);
  expect(await screen.findByRole("link", { name: "Exchange rates" })).toHaveAttribute("href", "/money/fx");
  const all = nav.flatMap((i) => [i, ...(i.children ?? [])]);
  expect(all.filter((i) => i.href.startsWith("/money/fx") || i.label === "Exchange rates")).toEqual([]);
  expect(areaForPath("/money/fx")?.label).toBe("Money");
});
