import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { quoteRepo } from "../quotes/data";
import { QuoteForm } from "../quotes/form";
import { requisitionRepo } from "./data";
import { RequisitionDetail } from "./detail";
import { RequisitionForm } from "./form";
import { RequisitionList } from "./list";
import { today } from "./masters";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

const status = async (id: string) => (await requisitionRepo.get(id))?.status;

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

describe("RequisitionList filters", () => {
  const numbers = () => screen.queryAllByRole("link", { name: /^REQ-/ }).map((a) => a.textContent);

  it("Waiting for approval shows only submitted ones", async () => {
    render(<RequisitionList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "REQ-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Waiting for approval" }));
    await waitFor(() => expect(numbers().sort()).toEqual(["REQ-000002", "REQ-000007"]));
  });

  it("Approved shows only approved ones; All brings every row back", async () => {
    render(<RequisitionList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "REQ-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Approved" }));
    await waitFor(() => expect(numbers()).toEqual(["REQ-000003"]));
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    await waitFor(() => expect(numbers()).toHaveLength(7));
  });

  it("an empty group says so instead of an empty table", async () => {
    await requisitionRepo.update("req-003", { status: "converted" });
    render(<RequisitionList />, { wrapper: AppProviders });
    await screen.findByRole("link", { name: "REQ-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Approved" }));
    expect(await screen.findByText("No requisition matches. Start one with New requisition.")).toBeInTheDocument();
  });

  it("the headline uses the singular for one waiting", async () => {
    await requisitionRepo.update("req-007", { status: "approved" });
    render(<RequisitionList />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "1 requisition is waiting for approval" })).toBeInTheDocument();
  });
});

describe("RequisitionDetail: every transition from the screen", () => {
  it("unknown id: an empty state with a way back", async () => {
    as("usr-aditi", <RequisitionDetail id="req-999" />);
    expect(await screen.findByText("We could not find that requisition.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to requisitions" })).toHaveAttribute("href", "/buying/requisitions");
  });

  it("the requester submits a draft, with a toast, and it lands as submitted", async () => {
    as("usr-kabir", <RequisitionDetail id="req-001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send to sourcing for approval" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000001 is with sourcing for approval."));
    expect(await status("req-001")).toBe("submitted");
  });

  it("sourcing cannot submit someone else's draft", async () => {
    as("usr-aditi", <RequisitionDetail id="req-001" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Send to sourcing for approval" })).toBeNull();
    expect(screen.getByText("Only the person who asked, or the founder, can send this for approval.")).toBeInTheDocument();
  });

  it("the founder can approve someone else's submitted requisition", async () => {
    as("usr-sujith", <RequisitionDetail id="req-007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve this requisition" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000007 is approved."));
    expect(await status("req-007")).toBe("approved");
  });

  it.each(["usr-meera", "usr-farah", "usr-rajesh"])("%s cannot approve or reject", async (userId) => {
    as(userId, <RequisitionDetail id="req-002" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Approve this requisition" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject it" })).toBeNull();
  });

  it("reject with whitespace only stays disabled and changes nothing", async () => {
    as("usr-aditi", <RequisitionDetail id="req-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "   \n " } });
    expect(screen.getByRole("button", { name: "Reject the requisition" })).toBeDisabled();
    expect(await status("req-002")).toBe("submitted");
  });

  it("closing the reject dialog with Keep it changes nothing and clears the reason", async () => {
    as("usr-aditi", <RequisitionDetail id="req-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "Over budget" } });
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByLabelText("Your reason")).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect(await status("req-002")).toBe("submitted");
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    expect(await screen.findByLabelText("Your reason")).toHaveValue("");
  });

  it("a rejected requisition keeps the trimmed reason and offers no more steps", async () => {
    as("usr-aditi", <RequisitionDetail id="req-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), { target: { value: "  Over budget  " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject the requisition" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000002 is rejected."));
    expect((await requisitionRepo.get("req-002"))?.rejectionReason).toBe("Over budget");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve this requisition" })).toBeNull());
    expect(screen.queryByRole("button", { name: "Reject it" })).toBeNull();
  });

  it("withdraw: Keep it in the confirm changes nothing", async () => {
    as("usr-kabir", <RequisitionDetail id="req-002" />);
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw it" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast).not.toHaveBeenCalled();
    expect(await status("req-002")).toBe("submitted");
  });

  it("sourcing cannot withdraw someone else's requisition", async () => {
    as("usr-aditi", <RequisitionDetail id="req-002" />);
    await screen.findByRole("button", { name: "Approve this requisition" });
    expect(screen.queryByRole("button", { name: "Withdraw it" })).toBeNull();
  });

  it.each(["req-004", "req-005", "req-006"])("the end state %s offers no action to the founder", async (id) => {
    as("usr-sujith", <RequisitionDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    for (const name of ["Send to sourcing for approval", "Approve this requisition", "Reject it", "Withdraw it", "Raise a purchase order"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).toBeNull();
  });
});

describe("convert (S1.9.2)", () => {
  it("raising a purchase order converts, navigates with ?fromRequisition=, and cannot be done twice", async () => {
    as("usr-sujith", <RequisitionDetail id="req-003" />);
    fireEvent.click(await screen.findByRole("button", { name: "Raise a purchase order" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/purchase-orders/new?fromRequisition=req-003"));
    expect(await status("req-003")).toBe("converted");
    const history = (await requisitionRepo.get("req-003"))!.history;
    expect(history.at(-1)?.text).toMatch(/purchase order/);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Raise a purchase order" })).toBeNull());
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).toBeNull();
  });

  it("the quote link carries ?fromRequisition=<id>", async () => {
    as("usr-sujith", <RequisitionDetail id="req-003" />);
    expect(await screen.findByRole("link", { name: "Ask suppliers for quotes" })).toHaveAttribute(
      "href",
      "/buying/quotes/new?fromRequisition=req-003",
    );
  });

  it("a submitted (not yet approved) requisition cannot be converted", async () => {
    as("usr-aditi", <RequisitionDetail id="req-002" />);
    await screen.findByRole("button", { name: "Approve this requisition" });
    expect(screen.queryByRole("button", { name: "Raise a purchase order" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).toBeNull();
  });

  it("the quote request form prefills free-text and material lines alike from the requisition", async () => {
    await requisitionRepo.update("req-001", { status: "approved" });
    as("usr-aditi", <QuoteForm fromRequisition="req-001" />);
    expect(await screen.findByDisplayValue("Trims for the winter shirt samples")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Brass buttons, 15 mm")).toBeInTheDocument();
    expect(screen.getByDisplayValue("1200")).toBeInTheDocument();
    expect(screen.getByDisplayValue("300")).toBeInTheDocument();
  });

  // Converting twice: a requisition already converted must not start a second quote request.
  it("an already converted requisition does not give a second quote request", async () => {
    as("usr-aditi", <QuoteForm fromRequisition="req-006" />);
    const before = (await quoteRepo.list({ pageSize: 50 })).items.filter((r) => r.requisitionId === "req-006").length;
    await screen.findByRole("button", { name: "Save as a draft" });
    fireEvent.change(screen.getByLabelText("Answer by"), { target: { value: "2099-01-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const after = (await quoteRepo.list({ pageSize: 50 })).items.filter((r) => r.requisitionId === "req-006").length;
    expect(after).toBe(before);
  });
});

describe("RequisitionForm: required fields and per-field errors", () => {
  const fill = ({ reason = "Buttons", needed = "2099-01-31", text = "Brass buttons", qty = "10" } = {}) => {
    fireEvent.change(screen.getByLabelText("What is this for?"), { target: { value: reason } });
    fireEvent.change(screen.getByLabelText("Needed by"), { target: { value: needed } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: text } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: qty } });
  };

  it("an empty form flags reason, date, item and quantity on their own fields", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(screen.getByLabelText("What is this for?")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("What is this for?")).toHaveAccessibleDescription(/Say what this is for/);
    expect(screen.getByLabelText("Needed by")).toHaveAccessibleDescription(/Pick a date/);
    expect(screen.getByLabelText("Quantity")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Say what is needed")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect((await requisitionRepo.list()).total).toBe(7);
  });

  it("a whitespace-only reason is refused", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill({ reason: "   " });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    expect(await screen.findByText("Say what this is for")).toBeInTheDocument();
    expect((await requisitionRepo.list()).total).toBe(7);
  });

  it.each(["0", "-5", "abc", "  "])("quantity %j is refused on the quantity field", async (qty) => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill({ qty });
    fireEvent.click(screen.getByRole("button", { name: "Send to sourcing for approval" }));
    await waitFor(() => expect(screen.getByLabelText("Quantity")).toHaveAttribute("aria-invalid", "true"));
    expect((await requisitionRepo.list()).total).toBe(7);
  });

  it("a fractional quantity is fine", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill({ qty: "0.5" });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000008 is saved as a draft."));
  });

  it("an error on the second item lands on the second item, not the first", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Add another item" }));
    fireEvent.change(screen.getByLabelText("Describe item 2"), { target: { value: "Thread" } });
    fireEvent.change(screen.getAllByLabelText("Quantity")[1], { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(screen.getAllByLabelText("Quantity")[1]).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getAllByLabelText("Quantity")[0]).not.toHaveAttribute("aria-invalid");
  });

  it("sending saves it as submitted with two history entries and a toast", async () => {
    localStorage.setItem(SESSION_KEY, "usr-kabir");
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send to sourcing for approval" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000008 is with sourcing for approval."));
    const saved = (await requisitionRepo.list({ pageSize: 50 })).items.find((r) => r.number === "REQ-000008")!;
    expect(saved.status).toBe("submitted");
    expect(saved.history).toHaveLength(2);
    expect(saved.history.every((h) => h.by === "Kabir Menon")).toBe(true);
    expect(saved.lines[0]).not.toHaveProperty("materialId");
  });

  it("the date field does not offer days before today", () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    expect(screen.getByLabelText("Needed by")).toHaveAttribute("min", today());
  });

  // The date input sets min=today, but a typed or pasted past date still reaches save().
  it("a needed-by date in the past is refused", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fill({ needed: "2020-01-01" });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(screen.getByLabelText("Needed by")).toHaveAttribute("aria-invalid", "true"));
    expect((await requisitionRepo.list()).total).toBe(7);
  });
});
