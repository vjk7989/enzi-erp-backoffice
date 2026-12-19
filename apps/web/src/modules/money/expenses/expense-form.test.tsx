import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { journalRepo, periodRepo } from "../data";
import { ExpenseForm } from "./expense-form";
import { expenseRepo } from "./data";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (importOriginal) => ({ ...(await importOriginal<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: 100 };
const show = (user = "usr-farah") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<ExpenseForm />, { wrapper: AppProviders });
};
const pick = async (label: string, option: string) => {
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const submit = async () => fireEvent.click(await screen.findByRole("button", { name: "Record and post" }));
const alertText = async () => (await screen.findByRole("alert")).textContent;
const fillLine = async (amount: string, gst?: string) => {
  await pick("Account", "6410 · Marketing");
  await type("What for", "Lookbook shoot");
  await type("Amount before GST", amount);
  if (gst) await pick("GST %", gst);
};

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("ExpenseForm", () => {
  it("shows the no-access state without money.post", async () => {
    show("usr-aditi");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.getByText("Only finance or the founder can record an expense.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record and post" })).toBeNull();
  });

  it("shows the R8 sentences for a blank payee and a bad amount", async () => {
    show();
    await fillLine("1.234");
    await submit();
    expect(await alertText()).toBe("Say who was paid. Use at most 2 decimals.");
    await type("Amount before GST", "0");
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Say who was paid. Enter an amount above zero."));
    expect(await expenseRepo.list(ALL)).toMatchObject({ items: [] });
  });

  it("asks for a line after Remove, and refuses a future date", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await submit();
    expect(await alertText()).toBe("Add at least one line.");
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    await fillLine("100");
    await type("Date", "2999-01-01");
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("An expense cannot be dated after today."));
  });

  it("records and posts the Studio Lumen expense, then opens it", async () => {
    show();
    await type("Paid to", "Studio Lumen");
    await type("Date", "2026-12-10");
    await fillLine("45000", "18");
    expect(await screen.findByText(/Total ₹53,100\.00/)).toBeInTheDocument();
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/money/expenses/view?id=exp-in-000001"));
    expect((await journalRepo.list(ALL)).items).toHaveLength(1);
  });

  it("keeps the form and saves nothing when the period is closed", async () => {
    for (const p of (await periodRepo.list(ALL)).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    show();
    await type("Paid to", "Studio Lumen");
    await type("Date", "2026-12-10");
    await fillLine("100", "0");
    await submit();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByLabelText("Paid to")).toHaveValue("Studio Lumen");
    expect((await expenseRepo.list(ALL)).items).toHaveLength(0);
    expect((await journalRepo.list(ALL)).items).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("hides GST and Store for the Singapore company", async () => {
    show();
    expect(await screen.findByLabelText("GST %")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Store" })).toBeInTheDocument();
    await pick("Company", "ENZI Singapore");
    expect(screen.queryByLabelText("GST %")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Store" })).toBeNull();
  });
});
