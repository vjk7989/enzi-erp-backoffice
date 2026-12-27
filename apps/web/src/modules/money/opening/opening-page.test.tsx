import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { BookDetail } from "../books/detail";
import { journalRepo } from "../data";
import { OpeningBalancesPage } from "./opening-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const as = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Opening balances page", () => {
  it("shows live totals, refuses an unbalanced entry with one item per sentence, then posts", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "800000");
    await type("Credit 2000 Trade payables", "300000");
    const totals = screen.getByRole("group", { name: "Opening totals" });
    expect(totals).toHaveTextContent("Total debits ₹8,00,000.00");
    expect(totals).toHaveTextContent("Total credits ₹3,00,000.00");
    expect(totals).toHaveTextContent("Difference ₹5,00,000.00");
    fireEvent.click(screen.getByRole("button", { name: "Post opening balances" }));
    const alert = await screen.findByRole("alert", { name: "Opening balance problems" });
    expect(within(alert).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await type("Credit 3000 Share capital", "500000");
    fireEvent.click(screen.getByRole("button", { name: "Post opening balances" }));
    expect(await screen.findByRole("table", { name: "Posted opening balances" })).toBeInTheDocument();
    expect(screen.getByText(/Posted as/)).toHaveTextContent(/on 1 Nov 2026\./);
    expect(screen.getByText("To change them, reverse that journal, then enter them again.")).toBeInTheDocument();
    expect((await journalRepo.list({ pageSize: 100 })).items.filter((j) => j.memo === "Opening balances")).toHaveLength(1);
  });

  it("lists every bad row in one refusal", async () => {
    as("usr-farah", <OpeningBalancesPage companyId="co-in" />);
    await type("Debit 1100 Bank", "12a");
    await type("Debit 2000 Trade payables", "1.234");
    fireEvent.click(screen.getByRole("button", { name: "Post opening balances" }));
    const alert = await screen.findByRole("alert", { name: "Opening balance problems" });
    await waitFor(() => expect(within(alert).getAllByRole("listitem")).toHaveLength(2));
  });

  it("hides the inputs from someone who cannot post", async () => {
    as("usr-anil", <OpeningBalancesPage companyId="co-in" />);
    expect(await screen.findByText("Only finance or the founder can post opening balances.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post opening balances" })).not.toBeInTheDocument();
  });

  it("is linked from the book page", async () => {
    as("usr-farah", <BookDetail id="co-in" />);
    expect(await screen.findByRole("link", { name: "Opening balances" })).toHaveAttribute("href", "/money/books/opening?id=co-in");
  });
});
