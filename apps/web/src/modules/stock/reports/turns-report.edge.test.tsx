import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { StockReportsPage } from "./reports-page";

// E22.6 AC 3-4: Inventory turns screen. Today pinned to 22 Dec 2026, 10:00 IST.
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 30000 });

const params = vi.hoisted(() => ({ q: "report=turns" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/reports" }));

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;
beforeEach(() => {
  params.q = "report=turns";
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  resetAll();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

const NOTE = "Finance valuation (moving average); COGS = pieces sold × average cost at the end date.";
const COLUMNS = ["Name", "COGS", "Opening value", "Closing value", "Average", "Turns", "Days on hand"];
const RANGE_ERROR = "Give a start date and an end date that is not before it.";
const heading = () => screen.findByRole("heading", { name: "Inventory turns", level: 2 });
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const totals = () => screen.findByLabelText("Totals");

function spyDownload() {
  const create = vi.fn((_b: Blob) => "blob:x");
  URL.createObjectURL = create as never;
  URL.revokeObjectURL = vi.fn();
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, text: async () => (create.mock.calls[0]![0] as Blob).text() };
}

async function pick(combo: string, option: string) {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

describe("Inventory turns filters and layout (AC 3)", () => {
  it("defaults: current fiscal month (1-31 Dec), Group by Store, a company picked", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-31");
    expect(screen.getByRole("combobox", { name: "Group by" })).toHaveTextContent("Store");
    // books load after the heading; the default co-in book then shows its company name
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Company" }).textContent).not.toBe(""));
  });

  it("shows the seven columns in order and the note sentence word for word", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    await waitFor(() => expect(screen.getAllByRole("columnheader").map((h) => h.textContent?.trim())).toEqual(COLUMNS));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("Group by offers Store, Department and Style", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Group by" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Store", "Department", "Style"]);
  });

  it("the total is the same whichever way the rows are grouped (worked from summed inputs)", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    const byStore = (await totals()).textContent;
    await pick("Group by", "Department");
    await waitFor(async () => expect((await totals()).textContent).toBe(byStore));
    await pick("Group by", "Style");
    await waitFor(async () => expect((await totals()).textContent).toBe(byStore));
  });

  it("a one-day range (From = To) is accepted", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    setDate("From", "2026-12-22");
    setDate("To", "2026-12-22");
    expect(screen.queryByText(RANGE_ERROR)).not.toBeInTheDocument();
    expect(await heading()).toBeInTheDocument();
  });

  it("To one day before From is refused; a cleared From is refused too", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    setDate("From", "2026-12-10");
    setDate("To", "2026-12-09");
    expect(screen.getByText(RANGE_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Inventory turns", level: 2 })).not.toBeInTheDocument();
    setDate("To", "2026-12-31");
    setDate("From", "");
    expect(screen.getByText(RANGE_ERROR)).toBeInTheDocument();
  });

  it("a future range with no sales shows a blank ratio as – (COGS 0)", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    setDate("To", "2027-01-31");
    setDate("From", "2027-01-01");
    await waitFor(() => expect(screen.getByLabelText("Totals")).toHaveTextContent("Turns – · Days on hand –"));
    const table = screen.getByRole("table");
    for (const row of within(table).getAllByRole("row").slice(1)) {
      const cells = within(row).getAllByRole("cell").map((c) => c.textContent);
      expect(cells.slice(-2)).toEqual(["–", "–"]);
    }
  });
});

describe("CSV and the other reports (AC 4)", () => {
  it("exports stock-turns-<from>-to-<to>.csv with the column header, total last, and – for a blank ratio", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    setDate("To", "2027-01-31");
    setDate("From", "2027-01-01");
    await waitFor(() => expect(screen.getByLabelText("Totals")).toHaveTextContent("Turns –"));
    const dl = spyDownload();
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    expect(dl.names).toEqual(["stock-turns-2027-01-01-to-2027-01-31.csv"]);
    const lines = (await dl.text()).split("\r\n");
    expect(lines[0]).toBe(COLUMNS.join(","));
    expect(lines.at(-1)).toMatch(/^Total,.*,–,–$/);
    for (const l of lines.slice(1)) expect(l.endsWith(",–,–")).toBe(true);
  });

  it("the report list keeps every earlier stock report and adds Inventory turns", async () => {
    renderAs(<StockReportsPage />);
    await heading();
    for (const name of ["On hand", "Movements register", "Stock-outs", "Valuation", "Stock ageing", "By product level", "Transfer register", "Inventory turns"]) {
      expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("radio", { name: "Inventory turns" })).toBeChecked();
  });

  it("another report does not show the turns filters", async () => {
    params.q = "report=valuation";
    renderAs(<StockReportsPage />);
    expect(await screen.findByRole("heading", { name: "Valuation", level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Group by" })).not.toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});
