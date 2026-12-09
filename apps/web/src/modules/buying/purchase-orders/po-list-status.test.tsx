import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { PurchaseOrderList } from "./po-list";
import { renderAs } from "./test-utils";

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
  search = "";
});

const numbersOf = (...statuses: string[]) => seed.filter((p) => statuses.includes(p.status)).map((p) => p.number);

describe("PO list ?status=", () => {
  it("shows exactly the orders in the listed statuses, and says so", async () => {
    search = "status=sent,confirmed";
    renderAs(<PurchaseOrderList />);
    const want = numbersOf("sent", "confirmed");
    expect(want.length).toBeGreaterThan(0);
    for (const n of want) expect(await screen.findByText(n)).toBeInTheDocument();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(want.length);
    expect(screen.getByText(/Showing only orders that are sent or confirmed/)).toBeInTheDocument();
    expect(screen.queryByText(numbersOf("in-production")[0])).not.toBeInTheDocument();
  });

  it("a single status, and partly-received with received, match what the pipeline counts", async () => {
    search = "status=partly-received,received";
    renderAs(<PurchaseOrderList />);
    await screen.findByText(numbersOf("received")[0]);
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(numbersOf("partly-received", "received").length);
  });

  it("ignores unknown statuses and falls back to the group", async () => {
    search = "status=nonsense";
    renderAs(<PurchaseOrderList />);
    await screen.findByText("PO-IN-000212");
    expect(screen.queryByText(/Showing only orders/)).not.toBeInTheDocument();
    expect(screen.queryByText(numbersOf("draft")[0])).not.toBeInTheDocument(); // default group is Open
  });

  it("choosing a group chip drops the status filter from the URL", async () => {
    search = "status=shipped";
    renderAs(<PurchaseOrderList />);
    await screen.findByText(numbersOf("shipped")[0]);
    fireEvent.click(screen.getByRole("radio", { name: /^Draft/ }));
    expect(replace).toHaveBeenCalledWith("/buying/purchase-orders?group=draft");
  });
});
