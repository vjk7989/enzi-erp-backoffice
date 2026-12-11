import { formatINR } from "@enzi/ui";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { OrderList } from "../orders/orders-list";
import { SessionsList } from "../till/sessions-list";
import { SellingReportsPage } from "./reports-page";
import { SellingOverview } from "./selling-overview";

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/selling" }));

// "Today" is the Indian calendar day. Pin the zone so the day boundary is IST on every machine.
const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
beforeEach(() => {
  params.q = "";
  at("2026-12-11T09:00:00Z");
  resetAll();
});
afterEach(() => vi.useRealTimers());

const tile = (label: string) => screen.getByText(label).closest("a")!;

/** Captures the next CSV download: its file name and text. */
function captureDownload() {
  const create = vi.fn((_: Blob) => "blob:x");
  URL.createObjectURL = create as never;
  URL.revokeObjectURL = vi.fn();
  const out = { name: "", text: async () => (create.mock.calls[0][0] as Blob).text() };
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    out.name = this.download;
  });
  return { out, click };
}

const setRange = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
};

describe("overview tiles", () => {
  it("at 00:30 IST 'today' is the local day: no sales yet today, yesterday's store sales only in the 7-day meta", async () => {
    at("2026-12-10T19:00:00.000Z"); // 00:30 IST on 11 Dec, still 10 Dec in UTC
    renderAs(<SellingOverview />);
    await screen.findByText("Indiranagar");
    // Indiranagar sold 5,598 + 7,598 on 10 Dec, and 8,998 + 5,598 + 4,499 on 4 Dec (outside 5..11 Dec).
    expect(tile("Indiranagar")).toHaveTextContent(formatINR(0));
    expect(tile("Indiranagar")).toHaveTextContent(`${formatINR(13196)} in the last 7 days`);
  });

  it("the 7-day meta includes the day 6 days back and leaves out the day 7 days back", async () => {
    at("2026-12-10T09:00:00Z"); // today 10 Dec, week = 4..10 Dec
    renderAs(<SellingOverview />);
    await screen.findByText("Indiranagar");
    expect(tile("Indiranagar")).toHaveTextContent(formatINR(13196));
    expect(tile("Indiranagar")).toHaveTextContent(`${formatINR(13196 + 8998 + 5598 + 4499)} in the last 7 days`);
    // Web: 4 Dec 2,299 .. 8 Dec; 3 Dec has no web sale; 2 Dec (8 days back) is out.
    expect(tile("Web")).toHaveTextContent(`${formatINR(2299 + 3999 + 3799 + 2999 + 3299 + 2299 + 5598 + 2999)} in the last 7 days`);
  });

  it("with no sales in the window every channel still shows ₹0, and the returns rate shows '-'", async () => {
    at("2030-06-15T09:00:00Z");
    renderAs(<SellingOverview />);
    await screen.findByText("Bandra");
    for (const c of ["Web", "Bandra", "Khan Market", "Indiranagar", "Jubilee Hills"]) {
      expect(tile(c), c).toHaveTextContent(formatINR(0));
      expect(tile(c), c).toHaveTextContent(`${formatINR(0)} in the last 7 days`);
    }
    const rate = tile("Returns rate, 30 days");
    expect(rate).toHaveTextContent("-");
    expect(rate).toHaveTextContent("of 0 shipped pieces");
    expect(rate.textContent).not.toMatch(/NaN|Infinity|%/);
  });

  it("the not-shipped tile counts what its link opens: the orders list on the Not yet shipped chip", async () => {
    const { unmount } = renderAs(<SellingOverview />);
    const text = (await screen.findByText("Orders not yet shipped")).closest("a")!.textContent!;
    const shown = Number(/^Orders not yet shipped(\d+)/.exec(text)![1]);
    expect(shown).toBeGreaterThan(0);
    unmount();
    params.q = "chip=not-shipped";
    renderAs(<OrderList />);
    // Wait for the list to load (the caption reads "0 of 0" while pending).
    const caption = await screen.findByText(/^\d+ of [1-9]\d* orders$/);
    expect(Number(caption.textContent!.split(" ")[0])).toBe(shown);
  });

  it("the till-difference tile counts what its link opens for the founder", async () => {
    const { unmount } = renderAs(<SellingOverview />);
    expect(await screen.findByText("Open till differences")).toBeInTheDocument();
    expect(tile("Open till differences")).toHaveTextContent(/^Open till differences1/);
    unmount();
    params.q = "chip=difference";
    renderAs(<SessionsList />);
    expect(await screen.findByText(/^1 of \d+ till sessions$/)).toBeInTheDocument();
  });

  it("a store user's till-difference tile counts only their store's sessions, equal to the linked list's Difference rows", async () => {
    const { unmount } = renderAs(<SellingOverview />, "usr-priya");
    expect(await screen.findByText("Open till differences")).toBeInTheDocument();
    const shown = Number(/^Open till differences(\d+)/.exec(tile("Open till differences").textContent!)![1]);
    expect(shown).toBe(0); // the seeded difference is Khan Market's, not Bandra's
    unmount();
    params.q = "chip=difference";
    const list = renderAs(<SessionsList />, "usr-priya");
    const caption = await screen.findByText(/^\d+ of [1-9]\d* till sessions$/);
    expect(Number(caption.textContent!.split(" ")[0])).toBe(shown);
    expect(screen.getByText("No till session matches this filter.")).toBeInTheDocument();
    list.unmount();
    // The founder still sees the Khan Market difference.
    renderAs(<SellingOverview />);
    expect(await screen.findByText("Open till differences")).toBeInTheDocument();
    expect(tile("Open till differences")).toHaveTextContent(/^Open till differences1/);
  });
});

describe("chips read from the link", () => {
  it("orders list: an empty chip and a case-different chip fall back to Open", async () => {
    for (const q of ["chip=", "chip=NOT-SHIPPED", "chip=not-shipped%20"]) {
      params.q = q;
      const { unmount } = renderAs(<OrderList />);
      expect(await screen.findByRole("radio", { name: "Open" }), q).toBeChecked();
      unmount();
    }
  });

  it("till sessions: an unknown chip falls back to Waiting for review; no chip is the same default", async () => {
    for (const q of ["chip=bogus", ""]) {
      params.q = q;
      const { unmount } = renderAs(<SessionsList />);
      expect(await screen.findByRole("radio", { name: "Waiting for review" }), q).toBeChecked();
      unmount();
    }
  });

  it("every chip key the overview links to exists on the target list", async () => {
    params.q = "chip=not-shipped";
    const a = renderAs(<OrderList />);
    expect(await screen.findByRole("radio", { name: "Not yet shipped" })).toBeChecked();
    a.unmount();
    params.q = "chip=difference";
    renderAs(<SessionsList />);
    expect(await screen.findByRole("radio", { name: "Difference" })).toBeChecked();
  });
});

describe("reports: which report opens", () => {
  for (const [q, title] of [
    ["report=", "Daily sales summary"],
    ["report=bogus", "Daily sales summary"],
    ["report=DAILY-SALES", "Daily sales summary"],
    ["report=till", "Till sessions"],
    ["report=not-shipped", "Orders not shipped"],
    ["report=invoices", "Tax invoice register by GSTIN"],
    ["report=credit-notes", "Credit-note register"],
  ]) {
    it(`?${q} opens ${title}`, async () => {
      params.q = q;
      renderAs(<SellingReportsPage />);
      expect(await screen.findByRole("heading", { name: title, level: 2 })).toBeInTheDocument();
    });
  }
});

describe("reports: date range", () => {
  it("defaults to the last 30 days, today included", async () => {
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    expect(screen.getByLabelText("From")).toHaveValue("2026-11-12");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-11");
  });

  it("at 00:30 IST the default end is the local day, not the UTC day", async () => {
    at("2026-12-10T19:00:00.000Z");
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-11");
    expect(screen.getByLabelText("From")).toHaveValue("2026-11-12");
  });

  it("a single-day range lists only that day", async () => {
    const { out, click } = captureDownload();
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    setRange("2026-12-10", "2026-12-10");
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(out.name).toBe("selling-daily-sales-2026-12-10-2026-12-10.csv");
    expect(await out.text()).toBe("Date,Channel,Gross,Credit notes,Net,Pieces\r\n2026-12-10,Indiranagar,13196,0,13196,4");
    click.mockRestore();
  });

  it("a backwards range shows the message, no table and no download; fixing it brings the table back", async () => {
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    setRange("2026-12-10", "2026-12-09");
    expect(await screen.findByText("The end date is before the start date.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Daily sales summary", level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-10" } });
    expect(await screen.findByRole("heading", { name: "Daily sales summary", level: 2 })).toBeInTheDocument();
    expect(screen.queryByText("The end date is before the start date.")).not.toBeInTheDocument();
  });

  it("the backwards-range message holds on every report", async () => {
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    setRange("2026-12-10", "2026-12-09");
    for (const chip of ["Tax invoice register", "Orders not shipped", "Till sessions"]) {
      fireEvent.click(screen.getByRole("radio", { name: chip }));
      expect(screen.getByText("The end date is before the start date."), chip).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Download as CSV" }), chip).not.toBeInTheDocument();
    }
  });
});

describe("reports: CSV", () => {
  it("till CSV: store names, negative difference as a plain number, empty cells for an open till, no rupee sign", async () => {
    const { out, click } = captureDownload();
    params.q = "report=till";
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Till sessions", level: 2 });
    setRange("2026-12-10", "2026-12-11");
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(out.name).toBe("selling-till-2026-12-10-2026-12-11.csv");
    const text = await out.text();
    expect(text).not.toContain("₹");
    expect(text.split("\r\n")).toEqual([
      "Store,Date,Expected,Counted,Difference,Status",
      "Bandra,2026-12-11,,,,Open",
      "Indiranagar,2026-12-10,15196,15196,0,Reviewed",
      "Khan Market,2026-12-10,2000,1800,-200,Closed",
    ]);
    click.mockRestore();
  });

  it("tax register CSV for the seeded 30 days: totals equal the daily summary net for the same range", async () => {
    const first = captureDownload();
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Daily sales summary", level: 2 });
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(first.click).toHaveBeenCalled());
    const daily = (await first.out.text()).split("\r\n").slice(1).reduce((s, l) => s + Number(l.split(",")[4]), 0);
    first.click.mockRestore();

    const second = captureDownload();
    fireEvent.click(screen.getByRole("radio", { name: "Tax invoice register" }));
    await screen.findByRole("heading", { name: "Tax invoice register by GSTIN", level: 2 });
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(second.click).toHaveBeenCalled());
    expect(second.out.name).toBe("selling-invoices-2026-11-12-2026-12-11.csv");
    const lines = (await second.out.text()).split("\r\n");
    expect(lines[0]).toBe("GSTIN,Type,Number,Date,Taxable,CGST,SGST,IGST,Total");
    const register = lines.slice(1).reduce((s, l) => s + Number(l.split(",")[8]), 0);
    expect(lines).toHaveLength(48); // header + 46 seeded invoices + 1 seeded credit note
    expect(lines.filter((l) => l.includes(",Credit note,"))).toEqual(["27AAEZD1234A1Z5,Credit note,MH-CN-2627-00001,2026-12-03,-2541.53,-228.73,-228.74,0,-2999"]);
    expect(daily).toBe(lines.slice(1).filter((l) => l.includes(",Invoice,")).reduce((s, l) => s + Number(l.split(",")[8]), 0) - 2999);
    expect(Math.round(register * 100)).toBe(Math.round(daily * 100));
    second.click.mockRestore();
  });

  it("not-shipped CSV: paid date and age in local days, no rupee sign", async () => {
    const { out, click } = captureDownload();
    params.q = "report=not-shipped";
    renderAs(<SellingReportsPage />);
    await screen.findByRole("heading", { name: "Orders not shipped", level: 2 });
    setRange("2026-11-24", "2026-11-24");
    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const text = await out.text();
    expect(text).not.toContain("₹");
    // ENZ-100233 is paid at 20:00 UTC on 23 Nov = 01:30 IST on 24 Nov: it belongs to 24 Nov, 17 days before 11 Dec.
    expect(text).toContain("ENZ-100233,2026-11-24,4598,17,");
    click.mockRestore();
  });
});

describe("access matrix", () => {
  const allowed = { "usr-sujith": "founder", "usr-farah": "finance", "usr-rajesh": "warehouse", "usr-priya": "store", "usr-neha": "support", "usr-anil": "auditor" };
  const denied = { "usr-aditi": "sourcing", "usr-kabir": "designer", "usr-meera": "qc" };

  for (const [name, Page, heading] of [
    ["overview", SellingOverview, "Overview"],
    ["reports", SellingReportsPage, "Sales reports"],
  ] as const) {
    it(`${name}: allowed roles see it, the others are refused`, async () => {
      for (const [id, role] of Object.entries(allowed)) {
        const { unmount } = renderAs(<Page />, id);
        expect(await screen.findByRole("heading", { name: heading }), role).toBeInTheDocument();
        unmount();
      }
      for (const [id, role] of Object.entries(denied)) {
        const { unmount } = renderAs(<Page />, id);
        expect(await screen.findByText(/don't have access to Selling/), role).toBeInTheDocument();
        expect(screen.queryByText("Download as CSV"), role).not.toBeInTheDocument();
        expect(screen.queryByText("Orders not yet shipped"), role).not.toBeInTheDocument();
        unmount();
      }
    });
  }
});
