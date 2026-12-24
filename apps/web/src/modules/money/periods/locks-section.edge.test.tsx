import type { LockModule } from "@enzi/domain/finance/locks";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { lockRepo, periodRepo } from "../data";
import { LocksSection } from "./locks-section";
import { Periods } from "./page";

// E24.2 edges: rules R1, R2 and story E24.2 (AC 1-3) of docs/bmad/epics/e24-controls.md.
// Seed: Singapore has unposted buying events in November and no selling events, so its selling lock can move there.
const SEP = "2026-09-30";
const OCT = "2026-10-31";
const NOV = "2026-11-30";
const MONTH = "Lock to the end of";
const FOUNDER_ONLY = "Only the founder can move a lock back or remove it.";

const as = (userId: string, ui: ReactElement = <LocksSection companyIds={["co-sg", "co-in"]} />) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const store = (companyId: string, module: LockModule, through: string) => lockRepo.createWithId(`${companyId}:${module}`, { companyId, module, through, history: [] });
const stored = (id = "co-sg:selling") => lockRepo.get(id);
const count = async () => (await lockRepo.list({ pageSize: 100 })).total;
const box = (label: string) => screen.getByRole("combobox", { name: label });
const pick = async (label: string, option: string) => {
  fireEvent.click(box(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const openDialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Change" }, { timeout: 5_000 }));
  await screen.findByRole("dialog");
};
const saveButton = () => screen.getByRole("button", { name: "Save lock" });
const save = () => fireEvent.click(saveButton());
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5_000 });
const refusal = () => screen.findByRole("alert", {}, { timeout: 5_000 });
const reason = () => screen.queryByLabelText("Your reason");
const say = (value: string) => fireEvent.change(screen.getByLabelText("Your reason"), { target: { value } });
/** Month options offered now, without "No lock"; leaves `last` picked. */
const offered = async (last: string) => {
  fireEvent.click(box(MONTH));
  const end = await screen.findByRole("option", { name: last });
  const names = screen.getAllByRole("option").map((o) => o.textContent);
  fireEvent.click(end);
  expect(names[0]).toBe("No lock");
  return names.slice(1);
};
/** No month, reason or error; nothing to save. */
const expectClean = () => {
  expect(box(MONTH)).toHaveTextContent("Pick a month");
  expect(reason()).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(saveButton()).toBeDisabled();
};

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 14) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("the list (AC1, AC3)", () => {
  it("names each module and company with its own state and the year, and the page keeps two tables", async () => {
    await store("co-sg", "buying", "2025-12-31");
    await store("co-in", "buying", NOV);
    await store("co-in", "stock", "2027-01-31");
    as("usr-farah", <Periods />);
    const list = await screen.findByRole("list", { name: "Locks by module" }, { timeout: 5_000 });
    await waitFor(() =>
      expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "BuyingENZI Singapore: Locked to 31 Dec 2025ENZI India: Locked to 30 Nov 2026",
        "SellingENZI Singapore: OpenENZI India: Open",
        "StockENZI Singapore: OpenENZI India: Locked to 31 Jan 2027",
        "MoneyENZI Singapore: OpenENZI India: Open",
      ]),
    );
    await screen.findByText("co-in-2026-12", {}, { timeout: 5_000 });
    expect(screen.getAllByRole("table")).toHaveLength(2);
  });

  it.each(["usr-anil", "usr-kabir"])("%s, without period.close, sees the locks but no Change", async (userId) => {
    await store("co-sg", "selling", OCT);
    as(userId);
    expect(await screen.findByText("Locked to 31 Oct 2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });
});

describe("finance (AC2, AC3)", () => {
  it("moves a lock forward without a reason; the dialog closes and the list shows the new date", async () => {
    await store("co-sg", "selling", OCT);
    as("usr-farah");
    await openDialog();
    await pick("Module", "Selling");
    await pick(MONTH, "November 2026");
    expect(reason()).toBeNull();
    save();
    await closed();
    expect(await screen.findByText("Locked to 30 Nov 2026")).toBeInTheDocument();
    expect(await stored()).toMatchObject({ through: NOV, history: [{ by: "usr-farah", through: NOV }] });
    expect(await count()).toBe(1);
  });

  it.each(["September 2026", "No lock"])("choosing %s is refused in the dialog and nothing is stored", async (option) => {
    await store("co-sg", "selling", OCT);
    const before = await stored();
    as("usr-farah");
    await openDialog();
    await pick("Module", "Selling");
    await pick(MONTH, option);
    say("Late bill");
    save();
    expect(await refusal()).toHaveTextContent(FOUNDER_ONLY);
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeInTheDocument();
    expect(await stored()).toEqual(before);
  });

  it("a refusal for unposted items stays in the open dialog; another choice clears it", async () => {
    as("usr-farah");
    await openDialog();
    await pick(MONTH, "November 2026");
    save();
    expect(await refusal()).toHaveTextContent(/^On or before 2026-11-30: \d+ events are not posted\. Clear them before locking\.$/);
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeInTheDocument();
    expect(box(MONTH)).toHaveTextContent("November 2026");
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(await count()).toBe(0);
    await pick(MONTH, "October 2026");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a double click on Save stores one history entry", async () => {
    as("usr-farah");
    await openDialog();
    await pick("Module", "Selling");
    await pick(MONTH, "November 2026");
    const button = saveButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await closed();
    expect((await stored())?.history).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the founder (AC2)", () => {
  it.each([
    ["September 2026", SEP],
    ["No lock", undefined],
  ])("needs a reason, not just spaces, for %s", async (option, through) => {
    await store("co-sg", "selling", OCT);
    as("usr-sujith");
    await openDialog();
    await pick("Module", "Selling");
    await pick(MONTH, option);
    say("   ");
    save();
    expect(await refusal()).toHaveTextContent("Say why the lock is being moved back.");
    expect(await stored()).toMatchObject({ through: OCT, history: [] });
    say(" Late bill ");
    await waitFor(() => expect(saveButton()).toBeEnabled());
    save();
    await closed();
    const lock = await stored();
    expect(lock?.through).toBe(through);
    expect(lock?.history).toEqual([expect.objectContaining({ by: "usr-sujith", reason: "Late bill" })]);
    expect(await screen.findAllByText(through ? "Locked to 30 Sept 2026" : "Open")).toHaveLength(through ? 1 : 8);
  });

  it("choosing the month already locked is refused and adds no history", async () => {
    await store("co-sg", "selling", OCT);
    as("usr-sujith");
    await openDialog();
    await pick("Module", "Selling");
    await pick(MONTH, "October 2026");
    save();
    expect(await refusal()).toHaveTextContent("It is already locked to 2026-10-31.");
    expect(await stored()).toMatchObject({ through: OCT, history: [] });
  });
});

describe("the dialog's fields (AC2)", () => {
  it("offers only the chosen company's ended months, newest first", async () => {
    await periodRepo.remove("co-in-2026-07");
    as("usr-farah");
    await openDialog();
    const sg = ["November 2026", "October 2026", "September 2026", "August 2026", "July 2026", "June 2026", "May 2026", "April 2026"];
    expect(await offered("November 2026")).toEqual(sg);
    await pick("Company", "ENZI India");
    expect(await offered("November 2026")).toEqual(sg.filter((m) => m !== "October 2026"));
  });

  it.each([
    ["on its last day is not offered", new Date(2026, 10, 30, 23, 59), "October 2026"],
    ["on the day after is offered", new Date(2026, 11, 1, 0, 1), "November 2026"],
  ])("November %s", async (_name, now, newest) => {
    vi.setSystemTime(now);
    as("usr-farah");
    await openDialog();
    expect((await offered(newest))[0]).toBe(newest);
  });

  it.each([
    ["Company", "ENZI India"],
    ["Module", "Stock"],
  ])("changing %s clears the month, reason and error", async (label, option) => {
    await store("co-sg", "buying", OCT);
    await store("co-in", "buying", OCT);
    await store("co-sg", "stock", OCT);
    as("usr-farah");
    await openDialog();
    await pick(MONTH, "September 2026");
    say("Late bill");
    save();
    expect(await refusal()).toHaveTextContent(FOUNDER_ONLY);
    await pick(label, option);
    expectClean();
    await pick(MONTH, "September 2026");
    expect(reason()).toHaveValue("");
  });

  it("Cancel stores nothing and reopening starts clean", async () => {
    await store("co-sg", "buying", OCT);
    as("usr-farah");
    await openDialog();
    expectClean();
    await pick(MONTH, "No lock");
    say("Late bill");
    save();
    await refusal();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    await openDialog();
    expectClean();
    await pick(MONTH, "No lock");
    expect(reason()).toHaveValue("");
    expect(await stored("co-sg:buying")).toMatchObject({ through: OCT, history: [] });
  });
});
