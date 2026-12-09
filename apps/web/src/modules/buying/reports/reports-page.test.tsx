import { fireEvent, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../purchase-orders/test-utils";
import { ReportsPage } from "./reports-page";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("Reports page", () => {
  it("opens on the status report for this year with every status row", async () => {
    renderAs(<ReportsPage />);
    expect(await screen.findByRole("heading", { name: "Purchase orders by status" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-01-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-31");
    expect(await screen.findByText("Partly received")).toBeInTheDocument();
  });

  it("switches reports and offers a CSV only where there is a table", async () => {
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    fireEvent.click(screen.getByRole("radio", { name: "Late orders" }));
    expect(await screen.findByRole("heading", { name: "Late purchase orders" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Supplier invoices" }));
    expect(await screen.findByText("Supplier invoices arrive with the next screen.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
  });

  it("downloads the current table as CSV", async () => {
    const create = vi.fn(() => "blob:x");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAs(<ReportsPage />);
    await screen.findByText("Partly received");
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    expect(await blob.text()).toMatch(/^Status,Orders,Value\r\nDraft,/);
    click.mockRestore();
  });
});
