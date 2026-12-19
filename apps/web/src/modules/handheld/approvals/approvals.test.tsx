import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import { delegationRepo } from "@/src/modules/approvals/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { HandheldApprovals } from "./approvals";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const LEVEL1 = "po-sg-000009";
beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

describe("Phone approvals", () => {
  it("lists what waits for the founder, with the level line", async () => {
    renderAs(<HandheldApprovals />);
    expect(await screen.findByRole("region", { name: "PO-SG-000009" })).toBeInTheDocument();
    expect(screen.getByText("Level 1 of 1 · Founder")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "PO-IN-000220" })).not.toBeInTheDocument();
  });

  it("says nothing waits for someone who cannot decide", async () => {
    renderAs(<HandheldApprovals />, "usr-aditi");
    expect(await screen.findByText("Nothing waits for your approval.")).toBeInTheDocument();
  });

  it("shows level 2 to finance, with the budget meter", async () => {
    renderAs(<HandheldApprovals />, "usr-farah");
    const card = await screen.findByRole("region", { name: "PO-IN-000220" });
    expect(card).toHaveTextContent("Level 2 of 2 · Finance");
    expect(card).toHaveTextContent(/ % committed, /);
  });

  it("approves and moves the order on", async () => {
    renderAs(<HandheldApprovals />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("sent"));
    expect(vi.mocked(toast).mock.calls[0][0]).toMatch(/^Approved and sent to /);
  });

  it("refuses a reject without a reason, then rejects with one", async () => {
    renderAs(<HandheldApprovals />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Say why you are rejecting it."));
    expect((await poRepo.get(LEVEL1))?.status).toBe("pending-approval");
    fireEvent.change(document.getElementById("m-reject-reason")!, { target: { value: "Too dear" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.status).toBe("draft"));
    expect(toast).toHaveBeenCalledWith("Rejected. The order is back to draft.");
  });

  it("a delegate sees the order with 'for', and the record says so", async () => {
    await delegationRepo.create({ fromUserId: "usr-sujith", toUserId: "usr-farah", startDate: "2000-01-01", endDate: "2999-12-31" });
    renderAs(<HandheldApprovals />, "usr-farah");
    const card = await screen.findByRole("region", { name: "PO-SG-000009" });
    expect(card).toHaveTextContent("Level 1 of 1 · Founder · for Sujith");
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await poRepo.get(LEVEL1))?.approval?.levels[0].by).toBe("Farah Khan for Sujith"));
  });
});
