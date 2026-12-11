import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { SellingReportsPage } from "./reports-page";
import { SellingOverview } from "./selling-overview";

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/selling" }));

beforeEach(() => {
  params.q = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("Selling overview", () => {
  it("shows a tile per channel and the other three, each linking to a filtered list", async () => {
    renderAs(<SellingOverview />);
    expect(await screen.findByText("Bandra")).toBeInTheDocument();
    for (const c of ["Web", "Bandra", "Khan Market", "Indiranagar", "Jubilee Hills"]) expect(screen.getByText(c)).toBeInTheDocument();
    const href = (label: string) => screen.getByText(label).closest("a")?.getAttribute("href");
    expect(href("Orders not yet shipped")).toBe("/selling/orders?chip=not-shipped");
    expect(href("Open till differences")).toBe("/selling/till-sessions?chip=difference");
    expect(href("Returns rate, 30 days")).toBe("/selling/reports?report=returns");
    expect(href("Web")).toBe("/selling/reports?report=daily-sales");
  });

  it("counts the seeded closed session with a difference, and shows 'no rate' rather than NaN", async () => {
    renderAs(<SellingOverview />);
    const tile = (await screen.findByText("Open till differences")).closest("a")!;
    expect(tile).toHaveTextContent("1");
    expect(screen.getByText("Returns rate, 30 days").closest("a")!.textContent).not.toMatch(/NaN/);
  });

  it("is open to store, finance, support and auditor, and closed to designer and qc", async () => {
    for (const id of ["usr-priya", "usr-farah", "usr-neha", "usr-anil"]) {
      const { unmount } = renderAs(<SellingOverview />, id);
      expect(await screen.findByRole("heading", { name: "Overview" }), id).toBeInTheDocument();
      unmount();
    }
    for (const id of ["usr-kabir", "usr-meera"]) {
      const { unmount } = renderAs(<SellingOverview />, id);
      expect(await screen.findByText(/don't have access to Selling/), id).toBeInTheDocument();
      unmount();
    }
  });
});

describe("Selling reports page", () => {
  it("opens on the daily sales summary and switches between the six reports", async () => {
    renderAs(<SellingReportsPage />);
    expect(await screen.findByRole("heading", { name: "Daily sales summary", level: 2 })).toBeInTheDocument();
    for (const [chip, title] of [["Tax invoice register", "Tax invoice register by GSTIN"], ["Credit-note register", "Credit-note register"], ["Orders not shipped", "Orders not shipped"], ["Returns by reason", "Returns by reason"], ["Till sessions", "Till sessions"]]) {
      fireEvent.click(screen.getByRole("radio", { name: chip }));
      expect(await screen.findByRole("heading", { name: title, level: 2 })).toBeInTheDocument();
    }
  });

  it("opens on the report named in the link", async () => {
    params.q = "report=returns";
    renderAs(<SellingReportsPage />);
    expect(await screen.findByRole("heading", { name: "Returns by reason", level: 2 })).toBeInTheDocument();
  });

  it("downloads the visible report as selling-<report>-<from>-<to>.csv", async () => {
    const create = vi.fn(() => "blob:x");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    let name = "";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-08" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-09" } });
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(name).toBe("selling-daily-sales-2026-12-08-2026-12-09.csv");
    expect(await (create.mock.calls[0] as unknown as [Blob])[0].text()).toBe(
      "Date,Channel,Gross,Credit notes,Net,Pieces\r\n2026-12-08,Web,8597,0,8597,3\r\n2026-12-08,Khan Market,18395,0,18395,5\r\n2026-12-09,Bandra,26294,0,26294,6",
    );
    click.mockRestore();
  });

  it("shows an empty period without a download button, and refuses a backwards range", async () => {
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2030-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2030-01-31" } });
    expect(await screen.findByText("Nothing in this period.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2029-12-31" } });
    expect(await screen.findByText("The end date is before the start date.")).toBeInTheDocument();
  });

  it("is open to store, finance, support and auditor, and closed to designer and qc", async () => {
    for (const id of ["usr-priya", "usr-farah", "usr-neha", "usr-anil"]) {
      const { unmount } = renderAs(<SellingReportsPage />, id);
      expect(await screen.findByRole("heading", { name: "Sales reports" }), id).toBeInTheDocument();
      unmount();
    }
    for (const id of ["usr-kabir", "usr-meera"]) {
      const { unmount } = renderAs(<SellingReportsPage />, id);
      expect(await screen.findByText(/don't have access to Selling/), id).toBeInTheDocument();
      unmount();
    }
  });
});
