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

  it("switches reports", async () => {
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    fireEvent.click(screen.getByRole("radio", { name: "Late orders" }));
    expect(await screen.findByRole("heading", { name: "Late purchase orders" })).toBeInTheDocument();
  });

  it("shows the supplier invoice register with billed and difference in rupees, and downloads it", async () => {
    const create = vi.fn(() => "blob:x");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    fireEvent.click(screen.getByRole("radio", { name: "Supplier invoices" }));
    expect(await screen.findByRole("heading", { name: "Supplier invoice register" })).toBeInTheDocument();
    expect(await screen.findByText("ST-2291")).toBeInTheDocument();
    expect(screen.getAllByText("Difference to resolve").length).toBeGreaterThan(0);
    expect(screen.queryByText("Supplier invoices arrive with the next screen.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const text = await (create.mock.calls[0] as unknown as [Blob])[0].text();
    expect(text).toMatch(/^Invoice,Invoice date,Supplier,Order,Status,Billed,Difference\r\n/);
    expect(text).toContain("ST-2291,2026-12-04,Shree Textiles Surat,PO-IN-000212,Difference to resolve,");
    click.mockRestore();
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

describe("PO tracking and returns register chips", () => {
  it("show their tables and export CSV", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    fireEvent.click(screen.getByRole("radio", { name: "PO tracking" }));
    expect(await screen.findByRole("heading", { name: "PO tracking" })).toBeInTheDocument();
    expect(await screen.findByRole("columnheader", { name: "Pending" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(click).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("radio", { name: "Returns register" }));
    expect(await screen.findByRole("heading", { name: "Returns register" })).toBeInTheDocument();
    expect(await screen.findByRole("columnheader", { name: "Age in days" })).toBeInTheDocument();
  });
});
