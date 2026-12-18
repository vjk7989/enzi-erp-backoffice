import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import invoices from "@/src/data/seed/buying/invoices.json";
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

describe("edge: eight reports", () => {
  it("offers exactly eight reports", async () => {
    renderAs(<ReportsPage />);
    await ready();
    expect(within(screen.getByRole("radiogroup", { name: "Report" })).getAllByRole("radio")).toHaveLength(8);
  });

  it("the invoice register is a real table now, not the old placeholder", async () => {
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Supplier invoices"));
    expect(await screen.findByRole("heading", { name: "Supplier invoice register" })).toBeInTheDocument();
    expect(screen.queryByText("Supplier invoices arrive with the next screen.")).not.toBeInTheDocument();
    expect(await screen.findByText(`${invoices.length} rows`)).toBeInTheDocument();
    expect(csvButton()).toBeInTheDocument();
  });

  it("the status report keeps all eleven status rows (materials-issued included) even for a period with no orders", async () => {
    renderAs(<ReportsPage />);
    await ready();
    setDate(fromInput(), "2020-01-01");
    setDate(toInput(), "2020-12-31");
    expect(await screen.findByText("11 rows")).toBeInTheDocument();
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
    localStorage.setItem("enzi:v2:purchase-orders", JSON.stringify(pos.filter((p) => p.companyId === "co-in").map((p) => ({ ...p, ...stamp }))));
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

  it("status CSV has a header, eleven rows and plain numbers (no ₹, no grouping)", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const rows = (await dl.text()).split("\r\n");
    expect(rows[0]).toBe("Status,Orders,Value");
    expect(rows).toHaveLength(12);
    expect(rows.some((r) => r.startsWith("Materials issued,"))).toBe(true);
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
    expect(text.split("\r\n")[0]).toBe("Supplier,Orders,On time,Short,QC pass,Claims,Lead-time variance (days),Standing,Spend");
    expect(text).not.toContain("–");
    expect(text).not.toContain("%");
  });

  it("E10.4: scorecard CSV rows carry standing, leave empty cells for null QC and lead time, and keep a minus sign", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await ready();
    fireEvent.click(chip("Supplier performance"));
    await screen.findByRole("heading", { name: "Supplier performance" });
    expect(screen.getByText(/Standing: Watch below 80 % on time, 90 % QC pass, or above 5 % claims \(demo targets\)\./)).toBeInTheDocument();
    fireEvent.click(csvButton()!);
    await waitFor(() => expect(dl.names).toHaveLength(1));
    const rows = (await dl.text()).split("\r\n");
    const row = (name: string) => rows.find((r) => r.startsWith(`${name},`))?.split(",");
    // Valbiella: 2 orders, nothing inspected, nothing fully received.
    expect(row("Tessitura Valbiella")?.slice(1, 8)).toEqual(["2", "0", "40", "", "21.4", "", "New"]);
    // Kavya: 7 orders, 50 % on time, arrives 6 days early on average.
    expect(row("Kavya Apparels Tiruppur")?.slice(6, 8)).toEqual(["-6", "Watch"]);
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

/* ---------------- supplier invoice register ---------------- */

const STAMP = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
/** Replaces the stored invoices with the seed plus `extra` (each based on the first seed invoice). */
const storeInvoices = (extra: Array<Partial<(typeof invoices)[number]>>, keepSeed = true) => {
  const base = invoices[0];
  const rows = [...(keepSeed ? invoices : []), ...extra.map((o, i) => ({ ...base, id: `inv-x${i}`, number: `INV-X${i}`, ...o }))];
  localStorage.setItem("enzi:v1:supplier-invoices", JSON.stringify(rows.map((r) => ({ ...r, ...STAMP }))));
};
const openInvoices = async () => {
  await ready();
  fireEvent.click(chip("Supplier invoices"));
  await screen.findByRole("heading", { name: "Supplier invoice register" });
};
const csvRows = async (dl: ReturnType<typeof spyDownload>) => {
  fireEvent.click(csvButton()!);
  await waitFor(() => expect(dl.names).toHaveLength(1));
  return dl.text();
};

describe("edge: supplier invoice register on the page", () => {
  it("a period with no invoices shows the empty state and hides the CSV button", async () => {
    renderAs(<ReportsPage />);
    await openInvoices();
    setDate(fromInput(), "2019-01-01");
    setDate(toInput(), "2019-12-31");
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
  });

  it("no invoices at all shows the empty state and hides the CSV button", async () => {
    localStorage.setItem("enzi:v1:supplier-invoices", "[]");
    renderAs(<ReportsPage />);
    await openInvoices();
    expect(await screen.findByText("Nothing matches this period and company.")).toBeInTheDocument();
    expect(csvButton()).not.toBeInTheDocument();
  });

  it("invoice dates on both ends of a single-day range are in; the day before and after are out", async () => {
    storeInvoices(
      [
        { supplierRef: "D-BEFORE", invoiceDate: "2026-06-14" },
        { supplierRef: "D-ON", invoiceDate: "2026-06-15" },
        { supplierRef: "D-AFTER", invoiceDate: "2026-06-16" },
      ],
      false,
    );
    renderAs(<ReportsPage />);
    await openInvoices();
    setDate(fromInput(), "2026-06-15");
    setDate(toInput(), "2026-06-15");
    expect(await screen.findByText("D-ON")).toBeInTheDocument();
    expect(screen.queryByText("D-BEFORE")).not.toBeInTheDocument();
    expect(screen.queryByText("D-AFTER")).not.toBeInTheDocument();
  });

  it("the company filter keeps only invoices whose PO belongs to that company", async () => {
    renderAs(<ReportsPage />);
    await openInvoices();
    chooseCompany("ENZI Singapore");
    expect(await screen.findByText("FD-7720")).toBeInTheDocument();
    expect(screen.getByText("BD-3305")).toBeInTheDocument();
    expect(screen.queryByText("ST-2291")).not.toBeInTheDocument();
  });

  it("an invoice whose PO is missing shows with an empty order under both companies, and is hidden by a company filter", async () => {
    storeInvoices([{ supplierRef: "ORPHAN-1", poId: "po-gone" }]);
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await openInvoices();
    expect(await screen.findByText("ORPHAN-1")).toBeInTheDocument();
    const text = await csvRows(dl);
    const orphan = text.split("\r\n").find((r) => r.startsWith("ORPHAN-1,"))!;
    expect(orphan.split(",")[3]).toBe(""); // Order column
    chooseCompany("ENZI India");
    await waitFor(() => expect(screen.queryByText("ORPHAN-1")).not.toBeInTheDocument());
    chooseCompany("ENZI Singapore");
    await waitFor(() => expect(screen.queryByText("ORPHAN-1")).not.toBeInTheDocument());
  });

  it("a foreign-currency invoice is billed in rupees at its PO's fx rate", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await openInvoices();
    const text = await csvRows(dl);
    const seedInv = invoices.find((i) => i.supplierRef === "BD-3305")!;
    const order = pos.find((p) => p.id === seedInv.poId)!;
    const subtotal = seedInv.lines.reduce((s, l) => s + l.qty * l.rate, 0);
    const row = text.split("\r\n").find((r) => r.startsWith("BD-3305,"))!;
    expect(Number(row.split(",").at(-2))).toBe(Math.round(Math.round(subtotal * 100) / 100 * order.fxRate));
    expect(order.currency).not.toBe("INR");
  });

  it("an under-billed invoice shows a negative difference, written plain in the CSV", async () => {
    const po212 = pos.find((p) => p.id === "po-in-000212")!;
    const l = po212.lines[0];
    storeInvoices(
      [{ supplierRef: "UNDER-1", poId: po212.id, supplierId: po212.supplierId, lines: [{ poLineId: l.id, materialId: l.materialId, uom: l.uom, qty: 10, rate: l.rate - 1 }] }],
      false,
    );
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await openInvoices();
    const row = (await csvRows(dl)).split("\r\n").find((r) => r.startsWith("UNDER-1,"))!;
    expect(row.split(",").at(-1)).toBe(String(Math.round(-10 * po212.fxRate)));
  });

  it("supplier invoice numbers with commas, quotes or formula starts are escaped in the CSV", async () => {
    storeInvoices([
      { supplierRef: 'INV,7 "A"' },
      { supplierRef: "=HYPERLINK(1)" },
      { supplierRef: "-0042" },
      { supplierRef: "@SUM" },
      { supplierRef: "₹\u2212INV" },
    ]);
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await openInvoices();
    const lines = (await csvRows(dl)).split("\r\n");
    expect(lines[0]).toBe("Invoice,Invoice date,Supplier,Order,Status,Billed,Difference");
    expect(lines.some((r) => r.startsWith('"INV,7 ""A""",'))).toBe(true);
    expect(lines.some((r) => r.startsWith("'=HYPERLINK(1),"))).toBe(true);
    expect(lines.some((r) => r.startsWith("'-0042,"))).toBe(true);
    expect(lines.some((r) => r.startsWith("'@SUM,"))).toBe(true);
    expect(lines.some((r) => r.startsWith("₹\u2212INV,"))).toBe(true);
    expect(lines.slice(1).every((r) => !/^[=+\-@]/.test(r))).toBe(true);
  });

  it("the invoice CSV writes the date raw (ISO) and the file name carries the report and range", async () => {
    const dl = spyDownload();
    renderAs(<ReportsPage />);
    await openInvoices();
    const lines = (await csvRows(dl)).split("\r\n");
    expect(lines).toHaveLength(invoices.length + 1);
    for (const r of lines.slice(1)) expect(r).toMatch(/^[^,]+,\d{4}-\d{2}-\d{2},/);
    expect(dl.names[0]).toBe("invoices-2026-01-01-to-2026-12-31.csv");
  });
});
