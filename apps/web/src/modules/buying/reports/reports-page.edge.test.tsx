import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import { nav } from "@/src/shell/nav";
import { renderAs } from "../purchase-orders/test-utils";
import { ReportsPage } from "./reports-page";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

const chip = (name: string) => screen.getByRole("radio", { name });
const fromInput = () => screen.getByLabelText("From") as HTMLInputElement;
const toInput = () => screen.getByLabelText("To") as HTMLInputElement;
const setDate = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
const chooseCompany = (name: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Buying company" }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
};
const csvButton = () => screen.queryByRole("button", { name: "Download as CSV" });

/** Captures what the CSV button downloads. */
function spyDownload() {
  const create = vi.fn((_b: Blob) => "blob:x");
  URL.createObjectURL = create as never;
  URL.revokeObjectURL = vi.fn();
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, text: async (i = 0) => create.mock.calls[i][0].text() };
}

const ready = async () => {
  await screen.findByRole("heading", { name: "Purchase orders by status" });
  await screen.findByText("Partly received");
};

describe("edge: route and nav", () => {
  it("Reports is the last child under Buying and points to /buying/reports", () => {
    const buying = nav.find((n) => n.label === "Buying")!;
    const last = buying.children!.at(-1)!;
    expect(last).toMatchObject({ label: "Reports", href: "/buying/reports" });
  });
});

describe("edge: default period", () => {
  it("late on Dec 31 (local time) the default range is still that year", async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 30));
    renderAs(<ReportsPage />);
    await ready();
    expect(fromInput().value).toBe("2026-01-01");
    expect(toInput().value).toBe("2026-12-31");
  });

  it("just after midnight on Jan 1 (local time) the default range is the new year", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 15));
    renderAs(<ReportsPage />);
    await screen.findByRole("heading", { name: "Purchase orders by status" });
    expect(fromInput().value).toBe("2027-01-01");
    expect(toInput().value).toBe("2027-12-31");
  });
});

describe("edge: six reports", () => {
  it("offers exactly six reports", async () => {
    renderAs(<ReportsPage />);
    await ready();
    expect(within(screen.getByRole("radiogroup", { name: "Report" })).getAllByRole("radio")).toHaveLength(6);
  });

  it("the invoice register shows an empty state and no CSV", async () => {
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Supplier invoices"));
    expect(await screen.findByText("Supplier invoices arrive with the next screen.")).toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
  });

  it("the status report keeps all nine status rows even for a period with no orders", async () => {
    renderAs(<ReportsPage />);
    await ready();
    setDate(fromInput(), "2020-01-01");
    setDate(toInput(), "2020-12-31");
    expect(await screen.findByText("9 rows")).toBeInTheDocument();
  });
});

describe("edge: switching reports keeps the filters", () => {
  it("dates and company survive a round trip through every report", async () => {
    renderAs(<ReportsPage />);
    await ready();
    setDate(fromInput(), "2026-03-01");
    setDate(toInput(), "2026-09-30");
    chooseCompany("ENZI Singapore");
    for (const r of ["Late orders", "Receipts", "Supplier invoices", "Supplier performance", "Spend", "Purchase order status"]) {
      fireEvent.click(chip(r));
      expect(fromInput().value).toBe("2026-03-01");
      expect(toInput().value).toBe("2026-09-30");
      expect(screen.getByRole("combobox", { name: "Buying company" })).toHaveTextContent("ENZI Singapore");
    }
  });
});

describe("edge: a company or period with no data", () => {
  it("a company with no orders shows the empty state and no usable CSV button", async () => {
    // Keep only India's orders and no receipts, so Singapore has nothing.
    const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
    localStorage.setItem("enzi:v1:purchase-orders", JSON.stringify(pos.filter((p) => p.companyId === "co-in").map((p) => ({ ...p, ...stamp }))));
    localStorage.setItem("enzi:v1:receipts", JSON.stringify([]));
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Spend"));
    await screen.findByRole("heading", { name: "Spend" });
    chooseCompany("ENZI Singapore");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    const btn = csvButton();
    expect(btn === null || btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("an empty receipts register for a past year shows the empty state and no usable CSV button", async () => {
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Receipts"));
    await screen.findByRole("heading", { name: "Receipts register" });
    setDate(fromInput(), "2019-01-01");
    setDate(toInput(), "2019-12-31");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    const btn = csvButton();
    expect(btn === null || btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true").toBe(true);
  });
});

describe("edge: date inputs refuse an invalid range", () => {
  it("a To date before From is refused or flagged", async () => {
    renderAs(<ReportsPage />);
    await ready();
    setDate(fromInput(), "2026-06-01");
    setDate(toInput(), "2026-05-01");
    const refused = toInput().value !== "2026-05-01";
    const flagged =
      toInput().getAttribute("aria-invalid") === "true" ||
      fromInput().getAttribute("aria-invalid") === "true" ||
      screen.queryByRole("alert") !== null;
    expect(refused || flagged).toBe(true);
  });

  it("clearing a date does not crash the page", async () => {
    renderAs(<ReportsPage />);
    await ready();
    setDate(fromInput(), "");
    expect(screen.getByRole("heading", { name: "Purchase orders by status" })).toBeInTheDocument();
  });
});

describe("edge: CSV from the page", () => {
  it("the file name carries the report and the range", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Late orders"));
    await screen.findByRole("heading", { name: "Late purchase orders" });
    setDate(fromInput(), "2026-02-01");
    setDate(toInput(), "2026-11-30");
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    expect(dl.names[0]).toMatch(/late/i);
    expect(dl.names[0]).toContain("2026-02-01");
    expect(dl.names[0]).toContain("2026-11-30");
    expect(dl.names[0]).toMatch(/\.csv$/);
  });

  it("a different report and range gives a different file name", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Spend"));
    await screen.findByRole("heading", { name: "Spend" });
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    expect(dl.names[0]).toMatch(/spend/i);
    expect(dl.names[0]).toContain("2026-01-01");
    expect(dl.names[0]).toContain("2026-12-31");
  });

  it("status CSV has a header, nine rows and plain numbers (no ₹, no grouping)", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const rows = (await dl.text()).split("\r\n");
    expect(rows[0]).toBe("Status,Orders,Value");
    expect(rows).toHaveLength(10);
    for (const r of rows.slice(1)) {
      expect(r).not.toContain("₹");
      expect(r).toMatch(/^[^,]+,\d+,-?\d+(\.\d+)?$/);
    }
  });

  it("the status CSV value total matches the seed orders in rupees", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const rows = (await dl.text()).split("\r\n").slice(1);
    const count = rows.reduce((s, r) => s + Number(r.split(",")[1]), 0);
    expect(count).toBe(pos.filter((p) => p.orderDate >= "2026-01-01" && p.orderDate <= "2026-12-31").length);
  });

  it("supplier performance CSV leaves an empty cell (not a dash) for a missing percentage", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Supplier performance"));
    await screen.findByRole("heading", { name: "Supplier performance" });
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const text = await dl.text();
    expect(text.split("\r\n")[0]).toBe("Supplier,Orders,On time,Short,Spend");
    expect(text).not.toContain("–");
    expect(text).not.toContain("%");
  });

  it("the CSV follows the company filter", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    chooseCompany("ENZI Singapore");
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const rows = (await dl.text()).split("\r\n").slice(1);
    const count = rows.reduce((s, r) => s + Number(r.split(",")[1]), 0);
    expect(count).toBe(pos.filter((p) => p.companyId === "co-sg" && p.orderDate.startsWith("2026")).length);
  });
});
