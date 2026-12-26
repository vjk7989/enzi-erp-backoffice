// E35.2 edges: the cash in/out dialog against the rule, saving once, who gets the button, and the list in the close dialog and on the session page.
import { TENDER_METHODS, type Amounts, type CashMove } from "@enzi/domain/sales/till";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { CloseDialog } from "./close-dialog";
import { ALL, saleRepo, sessionRepo, type SaleRow } from "./data";
import { SessionView } from "./session-view";
import { TillPage } from "./till-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const PRIYA = "usr-priya"; // store, Bandra
const OPEN = "ses-seed-14"; // Bandra, float 2,000, no sales
const zero = Object.fromEntries(TENDER_METHODS.map((m) => [m, 0])) as Amounts;
const mv = (reason: CashMove["reason"], amount: number, note: string, at = "2026-12-11T06:00:00.000Z", by = "Priya Nair"): CashMove => ({ at, by, reason, amount, note });
const moves = async () => ((await sessionRepo.get(OPEN))!.cashMoves ?? []).map((m) => [m.reason, m.amount, m.note]);
const setMoves = (...cashMoves: CashMove[]) => sessionRepo.update(OPEN, { cashMoves });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn(); // jsdom lacks what Radix Select calls when it opens
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

async function openDialog() {
  const button = await screen.findByRole("button", { name: "Cash in or out" });
  button.focus();
  fireEvent.click(button);
  const d = within(await screen.findByRole("dialog"));
  await d.findByText(/^Up to ₹/);
  return d;
}
type D = Awaited<ReturnType<typeof openDialog>>;
const amount = (d: D) => d.getByLabelText<HTMLInputElement>("Amount (₹)");
const note = (d: D) => d.getByLabelText<HTMLInputElement>("Note");
const type = (d: D, a: string, n: string) => {
  fireEvent.change(amount(d), { target: { value: a } });
  fireEvent.change(note(d), { target: { value: n } });
};
const pick = async (d: D, name: string) => {
  fireEvent.keyDown(d.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name }));
};
const save = (d: D) => fireEvent.click(d.getByRole("button", { name: "Save" }));
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
/** Enter in a field, as a browser does it: the key first, then the form's submit unless the key was handled. jsdom leaves the second step out. */
const enter = (el: HTMLInputElement) => {
  if (fireEvent.keyDown(el, { key: "Enter", code: "Enter" })) act(() => el.form?.requestSubmit());
};

describe("the dialog and the rule agree", () => {
  it("after a sale with change and an earlier expense it offers 1,249.50: one paisa more is refused, exactly that is saved, then 0.00 is left", async () => {
    // cash sale 2,000 less change 650.50 = 1,349.50; less 100 already spent = 1,249.50
    const { id: _id, createdAt: _c, updatedAt: _u, ...seed } = (await saleRepo.list(ALL)).items[0] as SaleRow;
    await saleRepo.create({ ...seed, number: "BD-R-9001", storeId: "loc-store-bandra", sessionId: OPEN, tenders: [{ method: "cash", amount: 2000 }, { method: "card", amount: 700 }], changeGiven: 650.5 });
    await setMoves(mv("expense", 100, "Tea"));
    renderAs(<TillPage />, PRIYA);
    const d = await openDialog();
    expect(d.getByText("Up to ₹1,249.50 can be taken out; the float stays in the till.")).toBeInTheDocument();
    type(d, "1249.51", "Courier");
    save(d);
    expect(await d.findByRole("alert")).toHaveTextContent("Only ₹1,249.50 can be taken out; the float stays in the till.");
    expect(await moves()).toHaveLength(1);
    type(d, "1249.50", "Courier");
    save(d);
    await gone();
    expect(await moves()).toEqual([["expense", 100, "Tea"], ["expense", 1249.5, "Courier"]]);
    expect((await openDialog()).getByText("Up to ₹0.00 can be taken out; the float stays in the till.")).toBeInTheDocument();
  });

  it("every refusal shows beside the form and keeps the reason, the amount and the note that were typed", async () => {
    renderAs(<TillPage />, PRIYA);
    const d = await openDialog();
    await pick(d, "Change brought in (cash in)");
    const wrongAmount = "Enter the amount in rupees and paise, above zero";
    for (const [a, n, sentence] of [["", "From HO", wrongAmount], ["12a", "From HO", wrongAmount], ["0", "From HO", wrongAmount], ["1.005", "From HO", wrongAmount], ["500", "  ", "Write a note"]] as const) {
      type(d, a, n);
      save(d);
      await waitFor(() => expect(d.getByRole("alert")).toHaveTextContent(sentence));
      expect([amount(d).value, note(d).value]).toEqual([a, n]);
      expect(d.getByRole("combobox", { name: "Reason" })).toHaveTextContent("Change brought in");
      await waitFor(() => expect(d.getByRole("button", { name: "Save" })).toBeEnabled());
    }
    await pick(d, "Unspent money returned (cash in)");
    type(d, "1", "Left over");
    save(d);
    await waitFor(() => expect(d.getByRole("alert")).toHaveTextContent("More than this session's expenses cannot come back"));
    expect(await moves()).toEqual([]);
  });
});

describe("saving once", () => {
  it("a double click on Save records one movement and closes the dialog", async () => {
    renderAs(<TillPage />, PRIYA);
    const d = await openDialog();
    await pick(d, "Change brought in (cash in)");
    type(d, "500", "From HO");
    const button = d.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    fireEvent.click(button);
    await gone();
    expect(await moves()).toEqual([["change", 500, "From HO"]]);
  });

  it("Enter in the note saves, and pressing it twice records one movement", async () => {
    renderAs(<TillPage />, PRIYA);
    const d = await openDialog();
    await pick(d, "Change brought in (cash in)");
    type(d, "500", "From HO");
    const field = note(d);
    enter(field);
    enter(field);
    await gone();
    expect(await moves()).toEqual([["change", 500, "From HO"]]);
  });

  it("going back saves nothing, forgets what was typed and gives the focus back to the button; saving gives it back too", async () => {
    renderAs(<TillPage />, PRIYA);
    const opener = () => screen.getByRole("button", { name: "Cash in or out" });
    let d = await openDialog();
    type(d, "5", "Tea");
    fireEvent.click(d.getByRole("button", { name: "Back to the till" }));
    await gone();
    expect(await moves()).toEqual([]);
    await waitFor(() => expect(opener()).toHaveFocus());
    d = await openDialog();
    expect([amount(d).value, note(d).value]).toEqual(["", ""]);
    await pick(d, "Change brought in (cash in)");
    type(d, "5", "Coins");
    save(d);
    await gone();
    await waitFor(() => expect(opener()).toHaveFocus());
  });
});

describe("who gets the button", () => {
  const none = () => expect(screen.queryByRole("button", { name: "Cash in or out" })).not.toBeInTheDocument();

  it("no button for a store whose own till is closed, even while another store's till is open", async () => {
    await sessionRepo.update(OPEN, { status: "closed", closedAt: "2026-12-11T12:00:00.000Z", closedBy: "Priya Nair", counted: { ...zero, cash: 2000 }, expected: { ...zero, cash: 2000 } });
    await sessionRepo.create({ storeId: "loc-store-khan", openedAt: "2026-12-11T04:30:00.000Z", openedBy: "Sujith", float: 1000, status: "open" });
    renderAs(<TillPage />, PRIYA);
    expect(await screen.findByRole("button", { name: "Open till" })).toBeInTheDocument();
    none();
  });

  it.each([["finance", "usr-farah"], ["auditor", "usr-anil"], ["support", "usr-neha"], ["warehouse", "usr-rajesh"]])("no button for %s, though the till is open", async (_, user) => {
    renderAs(<TillPage />, user);
    expect(await screen.findByText("You can look at sales but not ring them up.")).toBeInTheDocument();
    none();
  });
});

describe("the list in the close dialog and on the session page", () => {
  const list = [
    mv("change", 1000, "From HO", "2026-12-11T04:35:00.000Z"),
    mv("expense", 350.5, "Courier", "2026-12-11T06:00:00.000Z", "Sujith"),
    mv("to-bank", 400, "Deposit slip 7", "2026-12-11T08:15:00.000Z"),
    mv("expense-returned", 50.25, "Left over", "2026-12-11T09:45:00.000Z"),
  ];
  // India time, in the order they were entered
  const lines = [
    "Change brought in · in ₹1,000.00 · From HO · 11 Dec 10:05 by Priya Nair",
    "Small store expense · out ₹350.50 · Courier · 11 Dec 11:30 by Sujith",
    "Sent to the bank · out ₹400.00 · Deposit slip 7 · 11 Dec 13:45 by Priya Nair",
    "Unspent money returned · in ₹50.25 · Left over · 11 Dec 15:15 by Priya Nair",
  ];
  const cashRow = async () => within((await screen.findByText("Cash", { selector: "td" })).closest("tr")!).getAllByRole("cell").map((c) => c.textContent);
  const shown = async () => within(await screen.findByRole("list", { name: "Cash in and out" })).getAllByRole("listitem").map((l) => l.textContent);

  it("close dialog: four lines in order, 2,299.75 expected, and that count closes the till without a reason", async () => {
    await setMoves(...list);
    const done = vi.fn();
    renderAs(<CloseDialog session={(await sessionRepo.get(OPEN))!} onOpenChange={done} />, PRIYA);
    expect(await shown()).toEqual(lines);
    expect((await cashRow())[1]).toBe("₹2,299.75"); // 2,000 + 1,000 - 350.50 - 400 + 50.25
    for (const [m, v] of [["cash", "2299.75"], ["card", "0"], ["store credit", "0"], ["points", "0"]]) fireEvent.change(screen.getByLabelText(`Counted ${m}`), { target: { value: v } });
    expect(screen.queryByLabelText("Reason for the difference")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close and send to head office" }));
    await waitFor(() => expect(done).toHaveBeenCalledWith(false));
    expect(await sessionRepo.get(OPEN)).toMatchObject({ status: "closed", expected: { cash: 2299.75 }, cashMoves: list });
  });

  it("session page: finance sees the same four lines and the expected cash while the till is open", async () => {
    await setMoves(...list);
    renderAs(<SessionView id={OPEN} />, "usr-farah");
    expect(await shown()).toEqual(lines);
    expect(await cashRow()).toEqual(["Cash", "₹2,299.75", "-", "-"]);
  });

  it.each([["no movements stored", undefined], ["an empty list", []]])("with %s neither screen has the heading or the list, and 2,000.00 is expected", async (_, cashMoves) => {
    if (cashMoves) await sessionRepo.update(OPEN, { cashMoves });
    const session = (await sessionRepo.get(OPEN))!;
    for (const ui of [<CloseDialog key="c" session={session} onOpenChange={() => {}} />, <SessionView key="s" id={OPEN} />]) {
      const { unmount } = renderAs(ui, PRIYA);
      expect((await cashRow())[1]).toBe("₹2,000.00");
      expect(screen.queryByText("Cash in and out")).not.toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Cash in and out" })).not.toBeInTheDocument();
      unmount();
    }
  });
});
