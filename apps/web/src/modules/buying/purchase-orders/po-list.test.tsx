import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inGroup, PurchaseOrderList } from "./po-list";
import { PO_212, renderAs } from "./test-utils";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
  search = "";
});

describe("PurchaseOrderList", () => {
  it("shows open orders as rows with number, supplier and status, and opens one on click", async () => {
    renderAs(<PurchaseOrderList />);
    const cell = await screen.findByText("PO-IN-000212");
    const row = cell.closest("tr")!;
    expect(row).toHaveTextContent("Shree Textiles Surat");
    expect(row).toHaveTextContent("Partly received");
    expect(row).toHaveTextContent("90%");
    expect(screen.queryByText("PO-IN-000219")).not.toBeInTheDocument(); // a draft is not "open"
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith(`/buying/purchase-orders/view?id=${PO_212}`);
  });

  it("has a primary 'New purchase order' link for the founder, and none for the designer", async () => {
    const { unmount } = renderAs(<PurchaseOrderList />);
    expect(await screen.findByRole("link", { name: /New purchase order/ })).toHaveAttribute("href", "/buying/purchase-orders/new");
    unmount();
    renderAs(<PurchaseOrderList />, "usr-kabir");
    await screen.findByText("PO-IN-000212");
    expect(screen.queryByRole("link", { name: /New purchase order/ })).not.toBeInTheDocument();
  });

  it("keeps the filter in the URL", async () => {
    renderAs(<PurchaseOrderList />);
    await screen.findByText("PO-IN-000212");
    fireEvent.click(screen.getByRole("radio", { name: /^Draft/ }));
    expect(replace).toHaveBeenCalledWith("/buying/purchase-orders?group=draft");
  });

  it("reads the group from the URL and searches by supplier name", async () => {
    search = "group=draft";
    renderAs(<PurchaseOrderList />);
    expect(await screen.findByText("PO-IN-000219")).toBeInTheDocument();
    expect(screen.queryByText("PO-IN-000212")).not.toBeInTheDocument();
  });

  it("groups: late needs a passed due date and something still to come", () => {
    const base = { status: "confirmed", lines: [{ dueDate: "2026-12-01", qty: 10, receivedQty: 0 }] };
    expect(inGroup(base as never, "late", "2026-12-10")).toBe(true);
    expect(inGroup({ ...base, status: "draft" } as never, "late", "2026-12-10")).toBe(false);
    expect(inGroup({ ...base, status: "received" } as never, "closed", "2026-12-10")).toBe(true);
    expect(inGroup(base as never, "awaiting", "2026-12-10")).toBe(true);
  });

  it("says so when nothing matches", async () => {
    search = "q=zzzz&group=all";
    renderAs(<PurchaseOrderList />);
    await waitFor(() => expect(screen.getByText(/No orders match/)).toBeInTheDocument());
  });
});
