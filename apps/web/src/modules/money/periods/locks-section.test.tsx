import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { lockRepo } from "../data";
import { Periods } from "./page";

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<Periods />, { wrapper: AppProviders });
};
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const locks = () => screen.findByRole("list", { name: "Locks by module" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save lock" }));
const locked = (through: string) => lockRepo.createWithId("co-sg:money", { companyId: "co-sg", module: "money", through, history: [] });

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it("lists each module per company, adds no table, and hides Change without period.close", async () => {
  await locked("2026-10-31");
  as("usr-anil");
  const rows = within(await locks()).getAllByRole("listitem").map((li) => li.textContent);
  expect(rows).toHaveLength(4);
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Locks by module" })).getAllByRole("listitem")[3]).toHaveTextContent("ENZI Singapore: Locked to 31 Oct 2026ENZI India: Open"));
  expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  expect(screen.getAllByRole("table")).toHaveLength(2);
});

it("shows the model's refusal in the dialog and writes nothing", async () => {
  await locked("2026-10-31");
  as("usr-farah");
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  await pick("Module", "Money");
  await pick("Lock to the end of", "No lock");
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Only the founder can move a lock back or remove it.");
  expect((await lockRepo.get("co-sg:money"))?.through).toBe("2026-10-31");
});

it("finance moves a lock forward; the founder removes it with a reason", async () => {
  await locked("2026-09-30");
  const finance = as("usr-farah");
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  await pick("Module", "Money");
  await pick("Lock to the end of", "October 2026");
  expect(screen.queryByLabelText("Your reason")).toBeNull();
  save();
  await waitFor(async () => expect((await lockRepo.get("co-sg:money"))?.through).toBe("2026-10-31"));
  finance.unmount();

  as("usr-sujith");
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  await pick("Module", "Money");
  await pick("Lock to the end of", "No lock");
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Say why the lock is being moved back.");
  fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Late bill" } });
  save();
  await waitFor(async () => expect((await lockRepo.get("co-sg:money"))?.through).toBeUndefined());
  expect((await lockRepo.get("co-sg:money"))?.history.at(-1)).toMatchObject({ by: "usr-sujith", reason: "Late bill" });
});

it("asks for no reason when the month already locked is picked", async () => {
  await locked("2026-10-31");
  as("usr-farah");
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  await pick("Module", "Money");
  await pick("Lock to the end of", "October 2026");
  expect(screen.queryByLabelText("Your reason")).toBeNull();
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("It is already locked to 2026-10-31.");
});
