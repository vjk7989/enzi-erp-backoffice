import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { fxRepo } from "../../buying/masters";
import { RatesPage } from "./rates-page";

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<RatesPage />, { wrapper: AppProviders });
};
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const count = async () => (await fxRepo.list({ pageSize: 10_000 })).total;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it("lists newest first, filters by currency, and is read-only without money.post", async () => {
  as("usr-anil");
  const total = await count();
  expect(await screen.findByRole("table", { name: `${total} of ${total} rates` })).toBeInTheDocument();
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("2026-12-08");
  expect(screen.queryByRole("button", { name: "Add rate" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Edit|Delete) / })).toBeNull();
  await pick("Currency", "CNY");
  const cny = (await fxRepo.list({ pageSize: 10_000 })).items.filter((r) => r.from === "CNY" || r.to === "CNY").length;
  expect(screen.getByRole("table", { name: `${cny} of ${total} rates` })).toBeInTheDocument();
});

it("adds a rate, showing a refusal in the dialog first, then edits and deletes it", async () => {
  as("usr-farah");
  const total = await count();
  fireEvent.click(await screen.findByRole("button", { name: "Add rate" }));
  const dialog = within(screen.getByRole("dialog"));
  await pick("From", "USD");
  await pick("To", "USD");
  fireEvent.change(dialog.getByLabelText("Rate"), { target: { value: "1.37" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save rate" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("Pick two different currencies.");
  await pick("To", "SGD");
  fireEvent.click(dialog.getByRole("button", { name: "Save rate" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await count()).toBe(total + 1);

  fireEvent.click(await screen.findByRole("button", { name: "Edit USD to SGD on 2026-12-14" }));
  fireEvent.change(screen.getByLabelText("Rate"), { target: { value: "1.38" } });
  fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect((await fxRepo.list({ pageSize: 10_000 })).items.find((r) => r.date === "2026-12-14")?.rate).toBe(1.38);

  fireEvent.click(await screen.findByRole("button", { name: "Delete USD to SGD on 2026-12-14" }));
  fireEvent.click(await screen.findByRole("button", { name: "Delete rate" }));
  await waitFor(async () => expect(await count()).toBe(total));
});
