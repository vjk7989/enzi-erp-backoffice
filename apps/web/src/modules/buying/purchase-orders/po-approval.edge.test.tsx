import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { TodayScreen } from "@/src/modules/attention/today";

import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

/* Edge cases for SB1.1 on the PO page, the PO form and Today, using the seeded pending orders. */

vi.mock("next/navigation", () => ({
  usePathname: () => "/today",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const LEVEL1 = "po-sg-000009"; // founder pending
const LEVEL2 = "po-in-000220"; // founder approved, finance pending
beforeEach(() => localStorage.clear());

const panel = () => screen.findByLabelText("Approval");

describe("edge: the PO page while waiting", () => {
  it("the stepper shows Draft as the current step", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />);
    await panel();
    const current = screen.getAllByRole("listitem").filter((li) => li.getAttribute("aria-current") === "step");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("Draft");
  });

  it("there is no 'Change this order' link and the edit form refuses a pending order", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />, "usr-aditi");
    await panel();
    expect(screen.queryByRole("link", { name: "Change this order" })).toBeNull();
  });

  it("the edit form for a pending order shows it cannot be changed", async () => {
    renderAs(<PurchaseOrderForm id={LEVEL1} />, "usr-sujith");
    expect(await screen.findByText(/can't be changed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it.each([
    ["finance at level 1", LEVEL1, "usr-farah"],
    ["the founder at level 2", LEVEL2, "usr-sujith"],
    ["the auditor", LEVEL1, "usr-anil"],
    ["qc", LEVEL2, "usr-meera"],
  ])("%s gets no Approve button", async (_n, id, user) => {
    renderAs(<PurchaseOrderDetail id={id} />, user);
    expect(within(await panel()).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("the founder can cancel a pending order; the approval panel goes and it is not decidable", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />);
    await panel();
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => {};
    fireEvent.click(screen.getByRole("button", { name: "Cancel the order" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.pointerDown(within(dialog).getByRole("combobox", { name: "Reason" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Order placed by mistake" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("cancelled"));
    const after = (await poRepo.get(LEVEL1))!;
    expect(after.cancellation).toMatchObject({ reason: "placed-by-mistake", by: expect.any(String) });
    expect(after.history[0].text).toBe("Cancelled the order: Order placed by mistake");
    await waitFor(() => expect(screen.queryByLabelText("Approval")).toBeNull());
  });

  it("reject, then sourcing sends it again: a fresh round with the founder pending", async () => {
    const { unmount } = renderAs(<PurchaseOrderDetail id={LEVEL1} />);
    fireEvent.click(within(await panel()).getByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Reason"), { target: { value: "Freight too high" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("draft"));
    unmount();

    renderAs(<PurchaseOrderDetail id={LEVEL1} />, "usr-aditi");
    // The rejected round stays visible on the draft.
    expect(within(await panel()).getByText(/Freight too high/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^Send to / }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("pending-approval"));
    const again = (await poRepo.get(LEVEL1))!;
    expect(again.approval?.outcome).toBe("pending");
    expect(again.approval?.levels).toEqual([{ role: "founder", status: "pending" }]);
  });

  it("withdraw by the submitter hides the panel on the draft (only reject/return keep it)", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL2} />, "usr-aditi");
    fireEvent.click(within(await panel()).getByRole("button", { name: "Withdraw" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL2))?.status).toBe("draft"));
    await waitFor(() => expect(screen.queryByLabelText("Approval")).toBeNull());
    expect((await poRepo.get(LEVEL2))?.approval?.outcome).toBe("withdrawn");
  });
});

describe("edge: Today shows the waiting orders to the right people", () => {
  const today = (id: string) => {
    localStorage.setItem(SESSION_KEY, id);
    return render(<TodayScreen />, { wrapper: AppProviders });
  };

  it("finance sees PO-IN-000220 as 'your approval' with its rupee value, and no other PO item", async () => {
    // Only invoices and notes are cleared; orders stay, so finance's PO-derived items are exactly the approval.
    // S2.3.2: the seeded GRN-000018 (short 3, damaged 1) also gives finance its carrier claim, which is not a PO item.
    // S3.4.2: finance also owns the seeded Khan Market till difference, which is not a PO item; its store is emptied too.
    for (const name of ["supplier-invoices", "returns", "till-sessions"]) localStorage.setItem(`enzi:v1:${name}`, "[]");
    today("usr-farah");
    expect((await screen.findAllByText("Waiting for your approval: PO-IN-000220 ₹10,75,200")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Receipt GRN-000018 short 2 / damaged 1: claim from the carrier").length).toBeGreaterThan(0);
    expect(screen.getByText(/^0 done · 0 for later · 2 to go$/)).toBeInTheDocument();
    expect(screen.queryByText(/PO-SG-000009/)).toBeNull();
  });

  it("the founder sees PO-SG-000009 as 'your approval' (USD order shown in rupees)", async () => {
    today("usr-sujith");
    expect((await screen.findAllByText("Waiting for your approval: PO-SG-000009 ₹2,76,883")).length).toBeGreaterThan(0);
  });

  it("sourcing, who submitted both, has no approval item", async () => {
    today("usr-aditi");
    await screen.findByText(/to go$|Nothing needs you right now\./);
    expect(screen.queryByText(/Waiting for .*approval: PO-/)).toBeNull();
  });
});
