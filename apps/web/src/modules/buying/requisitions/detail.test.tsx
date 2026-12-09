import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { RequisitionDetail } from "./detail";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const showAs = (userId: string, id: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<RequisitionDetail id={id} />, { wrapper: AppProviders });
};

describe("RequisitionDetail", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
    toast.mockClear();
  });

  it("shows the requisition as a sentence with its lines and history", async () => {
    showAs("usr-aditi", "req-002");
    expect(await screen.findByRole("heading", { level: 1, name: "Core jersey for the autumn restock" })).toBeInTheDocument();
    expect(screen.getByText("Single jersey 180 gsm · Ember")).toBeInTheDocument();
    expect(screen.getByText("600 kg")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
  });

  it("sourcing approves, and the status and toast say so", async () => {
    showAs("usr-aditi", "req-002");
    fireEvent.click(await screen.findByRole("button", { name: "Approve this requisition" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000002 is approved."));
    expect(await screen.findByRole("link", { name: "Ask suppliers for quotes" })).toBeInTheDocument();
  });

  it("reject needs a written reason", async () => {
    showAs("usr-sujith", "req-002");
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    const confirm = await screen.findByRole("button", { name: "Reject the requisition" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your reason"), { target: { value: "Over budget this month" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(await screen.findByText(/Over budget this month/, { selector: "p" })).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("REQ-000002 is rejected.");
  });

  it("the person who asked can withdraw but not approve; a stranger sees neither", async () => {
    const { unmount } = showAs("usr-kabir", "req-002");
    expect(await screen.findByRole("button", { name: "Withdraw it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve this requisition" })).toBeNull();
    unmount();

    showAs("usr-meera", "req-002");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Withdraw it" })).toBeNull();
    expect(screen.getByText("Waiting for sourcing or the founder to approve it.")).toBeInTheDocument();
  });

  it("withdraw asks first", async () => {
    showAs("usr-kabir", "req-002");
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw it" }));
    expect(await screen.findByText("Withdraw this requisition?")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Withdraw it" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000002 is withdrawn."));
  });

  it("an approved requisition can go to quotes, or become a purchase order", async () => {
    showAs("usr-aditi", "req-003");
    expect(await screen.findByRole("link", { name: "Ask suppliers for quotes" })).toHaveAttribute("href", "/buying/quotes/new?fromRequisition=req-003");
    fireEvent.click(screen.getByRole("button", { name: "Raise a purchase order" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/purchase-orders/new?fromRequisition=req-003"));
    expect(toast).toHaveBeenCalledWith("REQ-000003 is now a purchase order to fill in.");
  });

  it("the designer cannot raise a purchase order", async () => {
    showAs("usr-kabir", "req-003");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Raise a purchase order" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).toBeNull();
  });

  it("shows the rejection reason", async () => {
    showAs("usr-sujith", "req-004");
    expect(await screen.findByText("Hold until the winter range is signed off.")).toBeInTheDocument();
  });

  it("says so when the requisition does not exist", async () => {
    showAs("usr-sujith", "nope");
    expect(await screen.findByText("We could not find that requisition.")).toBeInTheDocument();
  });
});
