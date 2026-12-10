import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { SupplierQuote } from "@enzi/domain/procurement/quote-request";
import { QuoteCompare } from "./compare";
import { quoteRepo } from "./data";
import { QuoteDetail } from "./detail";
import { QuoteForm } from "./form";
import { QuoteList } from "./list";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

// Radix Select needs these in jsdom.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.releasePointerCapture ??= vi.fn();
});

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const rfqStatus = async (id: string) => (await quoteRepo.get(id))?.status;

const q = (supplierId: string, rates: Record<string, number>, over: Partial<SupplierQuote> = {}): SupplierQuote => ({
  supplierId,
  receivedAt: "2026-12-09",
  currency: "INR",
  fxToInr: 1,
  leadTimeDays: 20,
  validUntil: "2027-01-31",
  rates,
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

describe("QuoteList filters", () => {
  const numbers = () => screen.queryAllByRole("link", { name: /^RFQ-/ }).map((a) => a.textContent);

  it.each([
    ["Draft", ["RFQ-000002"]],
    ["Sent", ["RFQ-000003"]],
    ["Quotes in", ["RFQ-000001"]],
    ["Awarded", ["RFQ-000004"]],
    ["Cancelled", ["RFQ-000005"]],
  ])("%s shows only its requests", async (chip, expected) => {
    render(<QuoteList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "RFQ-000001" });
    fireEvent.click(screen.getByRole("radio", { name: chip }));
    await waitFor(() => expect(numbers()).toEqual(expected));
  });

  it("with nothing to compare, the headline says so", async () => {
    await quoteRepo.update("rfq-001", { status: "cancelled" });
    render(<QuoteList />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "No quotes are waiting to be compared" })).toBeInTheDocument();
  });
});

describe("QuoteDetail", () => {
  it("unknown id: an empty state with a way back", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-999" />);
    expect(await screen.findByText("We could not find that quote request.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to quotes" })).toHaveAttribute("href", "/buying/quotes");
  });

  it("cancel is confirmed first; Keep it changes nothing", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel this request" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Cancel this quote request?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect(await rfqStatus("rfq-003")).toBe("sent");
  });

  it.each(["rfq-002", "rfq-003", "rfq-001"])("%s can be cancelled after the confirm, with a toast", async (id) => {
    as("usr-sujith", <QuoteDetail id={id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel this request" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel the request" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is cancelled\.$/)));
    expect(await rfqStatus(id)).toBe("cancelled");
  });

  it.each(["rfq-004", "rfq-005"])("an awarded or cancelled request (%s) cannot be cancelled or receive quotes", async (id) => {
    as("usr-sujith", <QuoteDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Cancel this request" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record a quote" })).toBeNull();
  });

  it("a draft with no suppliers cannot be sent: a toast says why, status stays draft", async () => {
    await quoteRepo.update("rfq-002", { supplierIds: [] });
    as("usr-aditi", <QuoteDetail id="rfq-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send to 0 suppliers" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Choose at least one supplier to ask."));
    expect(await rfqStatus("rfq-002")).toBe("draft");
  });

  it("the record dialog only offers invited suppliers", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Who sent it?" }), { key: "Enter" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toHaveLength(3);
    expect(options).not.toContain("Bursa Dokuma Mills");
  });

  it.each(["0", "-5", "abc"])("a rate of %j is refused in the dialog", async (rate) => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.change(await screen.findByLabelText(/rate per kg/), { target: { value: rate } });
    fireEvent.click(screen.getByRole("button", { name: "Save this quote" }));
    expect(await screen.findByText("Enter a rate above zero, or leave the line empty")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await rfqStatus("rfq-003")).toBe("sent");
  });

  it("a negative lead time is refused on its field", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.change(await screen.findByLabelText("Lead time in days"), { target: { value: "-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save this quote" }));
    await waitFor(() => expect(screen.getByLabelText("Lead time in days")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("Lead time in days")).toHaveAccessibleDescription(/Enter the lead time in days/);
  });

  it("records a quote end to end: invited supplier, rate, lead time and validity; toast; quotes-in", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Who sent it?" }), { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Shree Textiles Surat" }), { key: "Enter" });
    fireEvent.change(await screen.findByLabelText(/rate per kg in INR/), { target: { value: "410" } });
    fireEvent.change(screen.getByLabelText("Lead time in days"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Prices hold until"), { target: { value: "2027-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save this quote" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The quote from Shree Textiles Surat is saved."));
    const saved = await quoteRepo.get("rfq-003");
    expect(saved?.status).toBe("quotes-in");
    expect(saved?.quotes).toEqual([expect.objectContaining({ supplierId: "sup-shree", leadTimeDays: 0, rates: { l1: 410 } })]);
  });

  it("a quote with every rate left empty is refused with a toast", async () => {
    as("usr-aditi", <QuoteDetail id="rfq-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a quote" }));
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Who sent it?" }), { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Shree Textiles Surat" }), { key: "Enter" });
    fireEvent.change(screen.getByLabelText("Lead time in days"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Prices hold until"), { target: { value: "2027-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save this quote" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Enter a rate for at least one line of this request."));
    expect((await quoteRepo.get("rfq-003"))?.quotes).toEqual([]);
  });
});

describe("QuoteCompare", () => {
  it("unknown id: an empty state with a way back", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-999" />);
    expect(await screen.findByText("We could not find that quote request.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to quotes" })).toHaveAttribute("href", "/buying/quotes");
  });

  it("a tie marks every tied supplier and says they tie", async () => {
    await quoteRepo.update("rfq-004", {
      status: "quotes-in",
      awardedSupplierId: undefined,
      quotes: [q("sup-shree", { l1: 300 }), q("sup-kavya", { l1: 300 })],
    });
    as("usr-aditi", <QuoteCompare id="rfq-004" />);
    expect(await screen.findByRole("heading", { level: 1, name: /tie for the lowest total\.$/ })).toBeInTheDocument();
    expect(screen.getAllByText("Lowest total")).toHaveLength(2);
    expect(screen.getAllByText("Lowest on this line")).toHaveLength(2);
  });

  it("all quotes missing a line: no overall winner and no award button", async () => {
    await quoteRepo.update("rfq-001", { quotes: [q("sup-shree", { l1: 500 }), q("sup-kavya", { l2: 500 })] });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "No supplier has priced every line, so there is no overall winner yet." }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Lowest total")).toBeNull();
    expect(screen.queryByRole("button", { name: /Award everything to/ })).toBeNull();
  });

  it("a USD quote is compared in rupees through its fx rate", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    // Bursa: USD 6.1 × 500 kg × 83.6 = ₹2,54,980
    expect(screen.getByText(/USD 6\.1 each · ₹2,54,980/)).toBeInTheDocument();
  });

  it("award is confirmed first; Keep it awards nothing and does not navigate", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Award everything to Shree Textiles Surat" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(push).not.toHaveBeenCalled();
    expect(await rfqStatus("rfq-001")).toBe("quotes-in");
  });

  it("the founder may award a dearer complete quote; it navigates to the PO draft ?fromQuote=", async () => {
    as("usr-sujith", <QuoteCompare id="rfq-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Award everything to Shree Textiles Surat" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Award everything to Shree Textiles Surat" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/purchase-orders/new?fromQuote=rfq-001"));
    expect(await quoteRepo.get("rfq-001")).toMatchObject({ status: "awarded", awardedSupplierId: "sup-shree" });
  });

  it("awarding twice is refused: once awarded, no award button remains", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Award everything to Bursa Dokuma Mills" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Award everything to Bursa Dokuma Mills" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /Award everything to/ })).toHaveLength(0));
    expect(screen.getByText(/Awarded to/)).toBeInTheDocument();
  });

  it("an already awarded request shows who won and offers no award", async () => {
    as("usr-sujith", <QuoteCompare id="rfq-004" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryAllByRole("button", { name: /Award everything to/ })).toHaveLength(0);
    expect(await screen.findByText("Kavya Apparels Tiruppur", { selector: "strong" })).toBeInTheDocument();
  });

  it("a cancelled request cannot be awarded", async () => {
    await quoteRepo.update("rfq-001", { status: "cancelled" });
    as("usr-sujith", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryAllByRole("button", { name: /Award everything to/ })).toHaveLength(0);
  });
});

describe("QuoteForm: required fields and per-field errors", () => {
  it("sending with no supplier chosen is refused on the supplier field, and nothing is saved", async () => {
    as("usr-aditi", <QuoteForm />);
    fireEvent.change(screen.getByLabelText("What are you asking for?"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    expect(await screen.findByText("Choose at least one supplier to ask.")).toBeInTheDocument();
    expect((await quoteRepo.list()).total).toBe(5);
  });

  it("missing due date and a zero quantity are both reported", async () => {
    as("usr-aditi", <QuoteForm />);
    // "Answer by" now starts a week out; clear it to get a missing due date.
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("What are you asking for?"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(screen.getByLabelText("Answer by")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByText("Quantity must be more than zero")).toBeInTheDocument();
    expect((await quoteRepo.list()).total).toBe(5);
  });

  it("a designer may draft but cannot send to suppliers", async () => {
    as("usr-kabir", <QuoteForm />);
    fireEvent.change(screen.getByLabelText("What are you asking for?"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: "Rib" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "10" } });
    fireEvent.click(await screen.findByRole("checkbox", { name: /Shree Textiles Surat/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send to the chosen suppliers" }));
    expect(await screen.findByText("Only sourcing or the founder can do that.")).toBeInTheDocument();
    expect((await quoteRepo.list()).total).toBe(5);
  });
});

describe("edge: RFQ form 'Answer by' defaults to a week from today (local time)", () => {
  afterEach(() => vi.useRealTimers());
  it.each([
    ["mid-month", new Date(2026, 5, 10, 12, 0), "2026-06-17"],
    ["across a month end, at local midnight", new Date(2026, 0, 28, 0, 0, 0), "2026-02-04"],
    ["across a year end, at local midnight", new Date(2026, 11, 28, 0, 0, 0), "2027-01-04"],
    ["one minute before midnight on Dec 31", new Date(2026, 11, 31, 23, 59, 0), "2027-01-07"],
    ["into a leap day", new Date(2028, 1, 22, 0, 0, 0), "2028-02-29"],
    ["across a leap-year February end", new Date(2028, 1, 25, 0, 0, 0), "2028-03-03"],
    ["across a 30-day month end", new Date(2026, 3, 30, 0, 0, 0), "2026-05-07"],
  ])("%s", async (_name, now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    as("usr-aditi", <QuoteForm />);
    expect(await screen.findByLabelText("Answer by")).toHaveValue(expected);
  });

  it("the default can be changed and saved, and a cleared date is still required", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 28, 0, 0, 0) });
    as("usr-aditi", <QuoteForm />);
    const due = await screen.findByLabelText("Answer by");
    fireEvent.change(due, { target: { value: "2027-02-01" } });
    expect(due).toHaveValue("2027-02-01");
    fireEvent.change(due, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(screen.getByLabelText("Answer by")).toHaveAttribute("aria-invalid", "true"));
  });
});
