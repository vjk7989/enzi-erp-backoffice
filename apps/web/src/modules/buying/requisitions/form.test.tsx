import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { requisitionRepo } from "./data";
import { RequisitionForm } from "./form";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

describe("RequisitionForm", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
    toast.mockClear();
  });

  it("says what is missing instead of saving", async () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Send to sourcing for approval" }));
    expect(await screen.findByText(/Say what this is for/)).toBeInTheDocument();
    expect((await requisitionRepo.list()).total).toBe(7);
  });

  it("saves a free-text line as a draft with the next number", async () => {
    localStorage.setItem(SESSION_KEY, "usr-kabir");
    render(<RequisitionForm />, { wrapper: AppProviders });
    fireEvent.change(screen.getByLabelText("What is this for?"), { target: { value: "Buttons for the shirts" } });
    fireEvent.change(screen.getByLabelText("Needed by"), { target: { value: "2099-01-31" } });
    fireEvent.change(screen.getByLabelText("Describe item 1"), { target: { value: "Brass buttons, 15 mm" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("REQ-000008 is saved as a draft."));
    const saved = (await requisitionRepo.list()).items.find((r) => r.number === "REQ-000008")!;
    expect(saved).toMatchObject({ status: "draft", requestedBy: "usr-kabir", lines: [{ description: "Brass buttons, 15 mm", qty: 500, uom: "m" }] });
    expect(push).toHaveBeenCalledWith(`/buying/requisitions/view?id=${saved.id}`);
  });

  it("an item can be added and removed, but the last one stays", () => {
    render(<RequisitionForm />, { wrapper: AppProviders });
    expect(screen.getByRole("button", { name: "Remove item 1" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Add another item" }));
    expect(screen.getByLabelText("Describe item 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove item 2" }));
    expect(screen.queryByLabelText("Describe item 2")).toBeNull();
  });
});
