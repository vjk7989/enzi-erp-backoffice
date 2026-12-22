import { fireEvent, screen } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { StockReportsPage } from "./reports-page";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("report=turns"), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/reports" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("Inventory turns report", () => {
  it("defaults to the current month and shows the columns, note and total", async () => {
    renderAs(<StockReportsPage />);
    expect(await screen.findByRole("heading", { name: "Inventory turns" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-31");
    expect(await screen.findByRole("columnheader", { name: "Days on hand" })).toBeInTheDocument();
    expect(screen.getByText(/Finance valuation \(moving average\)/)).toBeInTheDocument();
    expect(await screen.findByLabelText("Totals")).toHaveTextContent(/Total: COGS .* Turns .* Days on hand/);
  });

  it("refuses an end date before the start date", async () => {
    renderAs(<StockReportsPage />);
    fireEvent.change(await screen.findByLabelText("To"), { target: { value: "2026-11-01" } });
    expect(screen.getByText("Give a start date and an end date that is not before it.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Inventory turns" })).not.toBeInTheDocument();
  });
});
