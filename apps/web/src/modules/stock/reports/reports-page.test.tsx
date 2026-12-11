import { fireEvent, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { StockReportsPage } from "./reports-page";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/reports" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("Stock reports page", () => {
  it("opens on On hand and switches between the five reports", async () => {
    renderAs(<StockReportsPage />);
    expect(await screen.findByRole("heading", { name: "On hand" })).toBeInTheDocument();
    for (const [chip, title] of [["Movements register", "Movements register"], ["Stock-outs", "Stock-outs"], ["Valuation", "Valuation"], ["Transfer register", "Transfer register"]]) {
      fireEvent.click(screen.getByRole("radio", { name: chip }));
      expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    }
  });

  it("downloads the transfer register as CSV", async () => {
    const create = vi.fn(() => "blob:x");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAs(<StockReportsPage />);
    fireEvent.click(await screen.findByRole("radio", { name: "Transfer register" }));
    await screen.findByRole("heading", { name: "Transfer register" });
    const btn = await screen.findByRole("button", { name: "Download as CSV" });
    fireEvent.click(btn);
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(await (create.mock.calls[0] as unknown as [Blob])[0].text()).toMatch(/^Transfer,From,To,Status,Sent,Received,Missing,Resolved\r\nTR-/);
    click.mockRestore();
  });

  it("is open to every role with the Stock area, read-only (no edit controls), and closed to a designer", async () => {
    for (const [id, role] of [["usr-priya", "store"], ["usr-farah", "finance"]] as const) {
      const { unmount } = renderAs(<StockReportsPage />, id);
      expect(await screen.findByRole("heading", { name: "On hand" }), role).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /adjust|new|save/i })).not.toBeInTheDocument();
      unmount();
    }
    renderAs(<StockReportsPage />, "usr-kabir");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "On hand" })).not.toBeInTheDocument());
  });
});
