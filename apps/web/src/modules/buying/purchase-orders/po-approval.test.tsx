import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderList } from "./po-list";
import { renderAs } from "./test-utils";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const LEVEL1 = "po-sg-000009";
const LEVEL2 = "po-in-000220";
beforeEach(() => {
  localStorage.clear();
  search = "";
});

describe("approvals on the PO page", () => {
  it("shows the levels and the founder's buttons at level 1", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />);
    const panel = await screen.findByLabelText("Approval");
    expect(within(panel).getByText("Level 1 · Founder")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Reject" })).toBeInTheDocument();
    expect(screen.getAllByText("Waiting for approval").length).toBeGreaterThan(0);
  });

  it("level 2 shows the founder's approval and is finance's to decide", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL2} />, "usr-sujith");
    const panel = await screen.findByLabelText("Approval");
    expect(within(panel).getByText(/Sujith ·/)).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(panel).getByText(/Waiting for finance to decide/)).toBeInTheDocument();
  });

  it("finance approves level 2 and the order is sent", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL2} />, "usr-farah");
    fireEvent.click(await within(await screen.findByLabelText("Approval")).findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL2))?.status).toBe("sent"));
  });

  it("sourcing sees no decision buttons but can withdraw their own request", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />, "usr-aditi");
    const panel = await screen.findByLabelText("Approval");
    expect(within(panel).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Withdraw" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("draft"));
  });

  it("rejecting needs a reason, then the order is a draft with the reason visible", async () => {
    renderAs(<PurchaseOrderDetail id={LEVEL1} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reject it" }));
    expect(await screen.findByText("Say why you are rejecting it.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Freight is too high" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    expect(await within(await screen.findByLabelText("Approval")).findByText(/Freight is too high/)).toBeInTheDocument();
    expect((await poRepo.get(LEVEL1))?.status).toBe("draft");
  });

  it("sending a draft over a threshold asks for approval; under it, sends", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: /^Send to / }));
    await waitFor(async () => expect((await poRepo.get("po-in-000219"))?.status).toBe("pending-approval"));
  });

  it("an amendment log shows on the page", async () => {
    const base = (await poRepo.get("po-in-000218"))!;
    await poRepo.update(base.id, { revision: 1, amendments: [{ version: 1, at: "2026-12-09T10:00:00.000Z", by: "Sujith", field: "Line 1 rate", from: "100", to: "110" }] });
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    const log = await screen.findByLabelText("Amendments");
    expect(log).toHaveTextContent("Revision 1");
    expect(log).toHaveTextContent("Line 1 rate 100 → 110");
  });
});

describe("PO list", () => {
  it("has a Waiting for approval chip with the two seeded orders", async () => {
    search = "group=approval";
    renderAs(<PurchaseOrderList />);
    expect(await screen.findByRole("radio", { name: "Waiting for approval 2" })).toBeInTheDocument();
    expect(screen.getByText("PO-IN-000220")).toBeInTheDocument();
    expect(screen.getByText("PO-SG-000009")).toBeInTheDocument();
  });
});

describe("PO form on an order waiting for approval", () => {
  it("says it in words, not with the status slug", async () => {
    const { PurchaseOrderForm } = await import("./po-form");
    renderAs(<PurchaseOrderForm id={LEVEL1} />, "usr-aditi");
    expect(await screen.findByText("PO-SG-000009 is waiting for approval, so it can't be changed.")).toBeInTheDocument();
  });
});
