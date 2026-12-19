// E14.5 edges: the Record an expense form. Clock is 01:00 in India (19:30 UTC the day before), so "today" is the local day.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { toast } from "@enzi/ui";

import { journalRepo, periodRepo } from "../data";
import { expenseRepo } from "./data";
import { ExpenseForm } from "./expense-form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (importOriginal) => ({ ...(await importOriginal<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: 100 };
const TODAY = "2026-12-15";
const TOMORROW = "2026-12-16";

const show = (user = "usr-farah") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<ExpenseForm />, { wrapper: AppProviders });
};
const pickAt = async (label: string, i: number, option: string) => {
  fireEvent.click((await screen.findAllByRole("combobox", { name: label }))[i]!);
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const pick = (label: string, option: string) => pickAt(label, 0, option);
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const typeAt = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const submit = async () => fireEvent.click(await screen.findByRole("button", { name: "Record and post" }));
const alertText = async () => (await screen.findByRole("alert")).textContent;
const totalsText = () => screen.getByText(/^Amount (₹|S\$)/).textContent;
const fillLine = async (i: number, amount: string, gst?: string, account = "6410 · Marketing") => {
  await pickAt("Account", i, account);
  typeAt(`ex-desc-${i}`, "Lookbook shoot");
  typeAt(`ex-amount-${i}`, amount);
  if (gst) await pickAt("GST %", i, gst);
};

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T01:00:00+05:30"));
});
afterEach(() => vi.useRealTimers());

describe("defaults (§4.6)", () => {
  it("opens on ENZI India, the local today, 1100 paid from, no store, one blank line and zero totals", async () => {
    show();
    expect(await screen.findByLabelText("Date")).toHaveValue(TODAY);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Company" })).toHaveTextContent("ENZI India"));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Paid from" })).toHaveTextContent(/^1100/));
    expect(screen.getByRole("combobox", { name: "Store" })).toHaveTextContent("Not for a store");
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(1);
    expect(totalsText()).toBe("Amount ₹0.00 · GST ₹0.00 · Total ₹0.00");
  });

  it("without money.post (auditor) shows the no-access state with a way back", async () => {
    show("usr-anil");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to direct expenses" })).toHaveAttribute("href", "/money/expenses");
    expect(screen.queryByLabelText("Paid to")).toBeNull();
  });
});

describe("lines and live totals (R9 rounding)", () => {
  it("999.99 at 18% gives GST 180.00; adding 100 at 5% and removing the first line keeps the totals right", async () => {
    show();
    await fillLine(0, "999.99", "18");
    await waitFor(() => expect(totalsText()).toBe("Amount ₹999.99 · GST ₹180.00 · Total ₹1,179.99"));
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(2);
    await fillLine(1, "100", "5", "6420 · Shipping and courier");
    await waitFor(() => expect(totalsText()).toBe("Amount ₹1,099.99 · GST ₹185.00 · Total ₹1,284.99"));
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
    await waitFor(() => expect(totalsText()).toBe("Amount ₹100.00 · GST ₹5.00 · Total ₹105.00"));
    expect(document.getElementById("ex-amount-0")).toHaveValue("100");
    expect(document.getElementById("ex-amount-1")).toBeNull();
  });

  it("text that is not a number counts as zero in the totals and is refused", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "abc");
    expect(totalsText()).toBe("Amount ₹0.00 · GST ₹0.00 · Total ₹0.00");
    await submit();
    expect(await alertText()).toBe("Enter an amount above zero.");
  });

  it.each([
    ["0.001", "Use at most 2 decimals."],
    ["10.005", "Use at most 2 decimals."],
    ["-5", "Enter an amount above zero."],
  ])("amount %s is refused with %s and nothing is saved", async (amount, sentence) => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, amount);
    await submit();
    expect(await alertText()).toBe(sentence);
    expect((await expenseRepo.list(ALL)).items).toHaveLength(0);
  });

  it("0.01 (the smallest amount) is accepted", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "0.01", "0");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/expenses/view?id=exp-in-000001"));
  });

  it("a line with no account and no description gives both line sentences", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    typeAt("ex-amount-0", "100");
    await submit();
    const text = await alertText();
    expect(text).toContain("Choose an expense account.");
    expect(text).toContain("Say what it was for.");
  });
});

describe("date boundary against localToday()", () => {
  it("tomorrow is refused, and the local today (already the next day in India, not in UTC) is accepted", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "100", "0");
    await type("Date", TOMORROW);
    await submit();
    expect(await alertText()).toBe("An expense cannot be dated after today.");
    expect((await expenseRepo.list(ALL)).items).toHaveLength(0);
    await type("Date", TODAY);
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect((await expenseRepo.list(ALL)).items[0]).toMatchObject({ date: TODAY });
  });

  it("a blank date asks for the date", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "100", "0");
    await type("Date", "");
    await submit();
    expect(await alertText()).toContain("Choose the date.");
  });
});

describe("record and post (R10)", () => {
  it("shows the exact toast, trims the payee, drops a blank reference and opens the detail", async () => {
    show();
    await type("Paid to", "  Studio Lumen  ");
    await type("Their reference", "   ");
    await type("Date", "2026-12-10");
    await fillLine(0, "45000", "18");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/expenses/view?id=exp-in-000001"));
    const [journal] = (await journalRepo.list(ALL)).items;
    expect(toast).toHaveBeenCalledWith(`EXP-IN-000001 recorded and posted as ${journal!.number}.`);
    const [saved] = (await expenseRepo.list(ALL)).items;
    expect(saved).toMatchObject({ payee: "Studio Lumen", journalNumber: journal!.number });
    expect(saved!.reference).toBeUndefined();
  });

  it("a double click on Record and post records and posts once", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "100", "0");
    const btn = await screen.findByRole("button", { name: "Record and post" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await expenseRepo.list(ALL)).items).toHaveLength(1);
    expect((await journalRepo.list(ALL)).items).toHaveLength(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("a store picked on an India expense is saved on the record", async () => {
    show();
    await type("Paid to", "Bandra Power");
    await pick("Store", "Mumbai Bandra store");
    await fillLine(0, "12400", "0", "6330 · Store electricity");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await expenseRepo.list(ALL)).items[0]).toMatchObject({ storeId: "loc-store-bandra" });
  });

  it("after a closed-period refusal the button works again and the line is kept", async () => {
    for (const p of (await periodRepo.list(ALL)).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    show();
    await type("Paid to", "Studio Lumen");
    await fillLine(0, "100", "0");
    await submit();
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Record and post" })).toBeEnabled();
    expect(document.getElementById("ex-amount-0")).toHaveValue("100");
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("Singapore (R8, §4.6)", () => {
  it("shows S$ totals with no GST part and records EXP-SG-000001 in the SG book", async () => {
    show();
    await pick("Company", "ENZI Singapore");
    await type("Paid to", "Courier Co");
    await fillLine(0, "85", undefined, "6420 · Shipping and courier");
    await waitFor(() => expect(totalsText()).toBe("Amount S$85.00 · Total S$85.00"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/expenses/view?id=exp-sg-000001"));
    expect((await journalRepo.list(ALL)).items[0]).toMatchObject({ companyId: "co-sg" });
  });

  it("GST 18 and a store chosen on India are dropped when switching to Singapore; back to India the store is reset", async () => {
    show();
    await pick("Store", "Mumbai Bandra store");
    await type("Paid to", "Courier Co");
    await fillLine(0, "85", "18", "6420 · Shipping and courier");
    await pick("Company", "ENZI Singapore");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/expenses/view?id=exp-sg-000001"));
    const [saved] = (await expenseRepo.list(ALL)).items;
    expect(saved!.storeId).toBeUndefined();
    expect(saved!.lines[0]).toMatchObject({ gstPct: 0, amount: 85 });
    await pick("Company", "ENZI India");
    expect(await screen.findByRole("combobox", { name: "Store" })).toHaveTextContent("Not for a store");
  });
});
