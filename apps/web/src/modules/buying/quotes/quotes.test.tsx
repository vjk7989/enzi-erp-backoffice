import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { requisitionRepo } from "../requisitions/data";
import { QuoteCompare } from "./compare";
import { quoteRepo } from "./data";
import { QuoteDetail } from "./detail";
import { QuoteForm } from "./form";
import { QuoteList } from "./list";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

describe("QuoteList", () => {
  it("says how many requests have quotes to compare and filters by status", async () => {
    render(<QuoteList />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "1 request has quotes ready to compare" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Awarded" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "RFQ-000001" })).toBeNull());
    expect(screen.getByRole("link", { name: "RFQ-000004" })).toBeInTheDocument();
  });
});

describe("QuoteDetail", () => {
  it("shows who was asked and what each has answered", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-001" />);
    expect(await screen.findByRole("heading", { level: 1, name: "French terry for the hoodie run" })).toBeInTheDocument();
    expect(screen.getByText("Not every line")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Compare the quotes" })).toHaveAttribute("href", "/buying/quotes/compare?id=rfq-001");
    expect(await screen.findByRole("link", { name: "REQ-000006" })).toBeInTheDocument();
  });

  it("sends a draft to its suppliers", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send to 2 suppliers" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("RFQ-000002 is sent to 2 suppliers."));
    expect(await screen.findByRole("button", { name: "Record a quote" })).toBeInTheDocument();
  });

  it("records a quote, checking the fields first", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save this quote" }));
    expect(await screen.findByText("Choose who sent this quote")).toBeInTheDocument();
    expect(screen.getByText("Enter the lead time in days")).toBeInTheDocument();
    expect(screen.getByText("Say until when the prices hold")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it("only sourcing or the founder can act", async () => {
    as("usr-kabir", <QuoteDetail id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Record a quote" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Compare the quotes" })).toBeNull();
    expect(screen.getByText("Sourcing or the founder run quote requests.")).toBeInTheDocument();
  });

  it("an awarded request offers the purchase order", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-004" />);
    expect(await screen.findByRole("link", { name: "Raise the purchase order" })).toHaveAttribute("href", "/buying/purchase-orders/new?fromQuote=rfq-004");
  });
});

describe("QuoteCompare", () => {
  it("marks the cheapest per line and overall, and says so in the headline", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Bursa Dokuma Mills is the cheapest overall at ₹4,65,652." })).toBeInTheDocument();
    expect(screen.getAllByText("Lowest on this line")).toHaveLength(2);
    expect(screen.getAllByText("Lowest total")).toHaveLength(1);
    expect(screen.getByText("Not every line quoted")).toBeInTheDocument();
    expect(screen.getByText("Not quoted")).toBeInTheDocument();
  });

  it("awards after a confirm, keeps the note and opens the purchase order draft", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    fireEvent.change(await screen.findByLabelText(/Why this supplier/), { target: { value: "Best total" } });
    fireEvent.click(screen.getByRole("button", { name: "Award everything to Bursa Dokuma Mills" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Award everything to Bursa Dokuma Mills" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/purchase-orders/new?fromQuote=rfq-001"));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("awarded to Bursa Dokuma Mills"));
    const saved = await quoteRepo.get("rfq-001");
    expect(saved).toMatchObject({ status: "awarded", awardedSupplierId: "sup-bursa", comparisonNote: "Best total" });
  });

  it("a quote that skips a line cannot be awarded", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Award everything to Kavya/ })).toBeNull();
  });

  it("the designer can look but not award", async () => {
    as("usr-kabir", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /Award everything to/ })).toBeNull();
    expect(screen.getByText("Only sourcing or the founder can award a request.")).toBeInTheDocument();
  });

  it("says so when nothing has been quoted", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-003" />);
    expect(await screen.findByRole("heading", { level: 1, name: "No quotes are in yet, so there is nothing to compare." })).toBeInTheDocument();
  });
});

describe("QuoteForm", () => {
  it("defaults Answer by to a week from today", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 28, 9, 0) });
    try {
      render(<QuoteForm />, { wrapper: AppProviders });
      expect(await screen.findByLabelText("Answer by")).toHaveValue("2027-01-04");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows per-field errors instead of saving an empty request", async () => {
    render(<QuoteForm />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    expect(await screen.findByText("Say what you are asking for")).toBeInTheDocument();
    expect((await quoteRepo.list()).total).toBe(5);
  });

  it("starts from an approved requisition, and marks it converted when saved", async () => {
    as("usr-aditi", <QuoteForm fromRequisition="req-003" />);
    expect(await screen.findByDisplayValue("Linen poplin for the spring shirts")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Shree Textiles Surat/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("RFQ-000006 is sent to 1 supplier."));
    expect((await requisitionRepo.get("req-003"))?.status).toBe("converted");
    expect((await quoteRepo.list({ pageSize: 50 })).items.find((r) => r.number === "RFQ-000006")).toMatchObject({
      requisitionId: "req-003",
      status: "sent",
      lines: [{ id: "l1", materialId: "mat-lin-sage", qty: 900 }],
    });
  });
});
