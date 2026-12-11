// S4.2.6 edges: "Received" status from posted receipts that point at the arrival (plan S4.2.6 AC chips; spec "status comes from
// arrivalStatus and posted receipts"). Receipts do not carry arrivalId until S4.2.7, so the receipts hooks are stubbed here.
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ArrivalDetail } from "./arrival-detail";
import { ArrivalsList } from "./arrivals-list";

const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/src/modules/buying/receipts/data", () => ({
  receiptHooks: {
    useList: () => ({
      isLoading: false,
      data: {
        items: [
          { id: "r1", arrivalId: "arr-seed-1", status: "posted" },
          { id: "r2", arrivalId: "arr-seed-3", status: "draft" },
          { id: "r3", arrivalId: "arr-seed-2 ", status: "posted" },
        ],
      },
    }),
  },
}));

beforeEach(() => {
  localStorage.clear();
  nav.search = "";
});

describe("received arrivals", () => {
  it("only a posted receipt with the exact arrival id counts: 1 received, 2 waiting", async () => {
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(screen.getByRole("radio", { name: "Received 1" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Waiting to receive 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Documents missing 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
  });

  it("?show=received lists ARR-000001 only", async () => {
    nav.search = "show=received";
    renderAs(<ArrivalsList />);
    await screen.findByText("ARR-000001");
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Received");
  });

  it("a received arrival hides Receive goods even for the founder, but still warns about missing documents", async () => {
    renderAs(<ArrivalDetail id="arr-seed-1" />);
    await screen.findByText("ARR-000001");
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Certificate of origin");
  });

  it("a draft receipt does not make the arrival received", async () => {
    renderAs(<ArrivalDetail id="arr-seed-3" />);
    await screen.findByText("ARR-000003");
    expect(screen.getByRole("link", { name: "Receive goods" })).toBeInTheDocument();
  });
});
