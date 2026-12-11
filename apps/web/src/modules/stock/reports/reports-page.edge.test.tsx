import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { StockReportsPage } from "./reports-page";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/reports" }));

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;

beforeEach(() => {
  params.q = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

const heading = (name: string) => screen.findByRole("heading", { name, level: 2 });
const csvButton = () => screen.queryByRole("button", { name: "Download as CSV" });
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Captures the downloaded file name and text. */
function spyDownload() {
  const create = vi.fn((_b: Blob) => "blob:x");
  URL.createObjectURL = create as never;
  URL.revokeObjectURL = vi.fn();
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, text: async () => (create.mock.calls[0][0] as Blob).text() };
}

describe("?report= deep link", () => {
  it.each([
    ["stock-outs", "Stock-outs"],
    ["valuation", "Valuation"],
    ["movements", "Movements register"],
    ["transfers", "Transfer register"],
    ["on-hand", "On hand"],
  ])("report=%s opens %s", async (value, title) => {
    params.q = `report=${value}`;
    renderAs(<StockReportsPage />);
    expect(await heading(title)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: title })).toBeChecked();
  });

  it.each(["report=nope", "report=", "report=STOCK-OUTS", "report=%20stock-outs", ""])("'%s' falls back to On hand", async (q) => {
    params.q = q;
    renderAs(<StockReportsPage />);
    expect(await heading("On hand")).toBeInTheDocument();
  });
});

describe("dates and ranges", () => {
  it("as of a date before any movement shows nothing and offers no CSV", async () => {
    renderAs(<StockReportsPage />);
    await heading("On hand");
    await waitFor(() => expect(csvButton()).toBeInTheDocument());
    setDate("As of", "2000-01-01");
    expect(await screen.findByText("Nothing matches.")).toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
  });

  it("valuation before any movement shows nothing either", async () => {
    params.q = "report=valuation";
    renderAs(<StockReportsPage />);
    await heading("Valuation");
    setDate("As of", "2000-01-01");
    expect(await screen.findByText("Nothing matches.")).toBeInTheDocument();
  });

  it("a from date after the to date shows the error, no table and no CSV; fixing it brings the table back", async () => {
    params.q = "report=movements";
    renderAs(<StockReportsPage />);
    await heading("Movements register");
    setDate("From", "2026-12-20");
    expect(await screen.findByText("The end date is before the start date.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Movements register", level: 2 })).not.toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
    setDate("From", "2026-01-01");
    expect(await heading("Movements register")).toBeInTheDocument();
  });

  it("from equal to to is a valid one-day range", async () => {
    params.q = "report=movements";
    renderAs(<StockReportsPage />);
    await heading("Movements register");
    setDate("From", "2026-12-11");
    expect(screen.queryByText("The end date is before the start date.")).not.toBeInTheDocument();
    expect(await heading("Movements register")).toBeInTheDocument();
  });
});

describe("CSV export", () => {
  it("valuation downloads raw numbers under the column heads, named by the as-of date", async () => {
    params.q = "report=valuation";
    const dl = spyDownload();
    renderAs(<StockReportsPage />);
    await heading("Valuation");
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(dl.names).toHaveLength(1));
    expect(dl.names[0]).toBe("stock-valuation-2026-12-11.csv");
    const lines = (await dl.text()).split("\r\n");
    expect(lines[0]).toBe("Place,Owner,Pieces,Value");
    // Value is a plain number in the file (no ₹, no thousands separators).
    for (const l of lines.slice(1)) expect(l).toMatch(/,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
  });

  it("the movements register file is named by its range", async () => {
    params.q = "report=movements";
    const dl = spyDownload();
    renderAs(<StockReportsPage />);
    await heading("Movements register");
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(dl.names).toHaveLength(1));
    expect(dl.names[0]).toBe("stock-movements-2026-01-01-to-2026-12-11.csv");
    expect((await dl.text()).split("\r\n")[0]).toBe("Date,Kind,SKU,Place,State,Pieces,Reason");
  });
});

describe("who can open the reports", () => {
  it.each([["usr-anil", "auditor"], ["usr-priya", "store"], ["usr-rajesh", "warehouse"], ["usr-meera", "qc"], ["usr-aditi", "sourcing"]])("%s (%s) sees them", async (id) => {
    renderAs(<StockReportsPage />, id);
    expect(await heading("On hand")).toBeInTheDocument();
  });

  it("the auditor can still download (read-only, but export is allowed)", async () => {
    renderAs(<StockReportsPage />, "usr-anil");
    await heading("On hand");
    expect(await screen.findByRole("button", { name: "Download as CSV" })).toBeInTheDocument();
  });

  it("a designer is refused even with a deep link", async () => {
    params.q = "report=valuation";
    renderAs(<StockReportsPage />, "usr-kabir");
    await waitFor(() => expect(screen.queryByRole("radio", { name: "Valuation" })).not.toBeInTheDocument());
    expect(screen.queryByRole("heading", { name: "Valuation" })).not.toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
  });
});
