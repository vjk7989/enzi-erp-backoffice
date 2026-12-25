import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { GROUPS } from "@/src/modules/buying/purchase-orders/po-list";

import { NeedsAttention } from "./needs-attention";
import { BuyingOverview } from "./overview";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/buying" }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
});
afterEach(() => vi.useRealTimers());

const choose = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

/** Storage key of a demo store; purchase orders moved to v2 with work orders (SB2.1), suppliers with MSME data (E10.2). */
const storeKey = (name: string) => `enzi:v${name === "purchase-orders" || name === "suppliers" ? 2 : 1}:${name}`;

/** Empty every store that feeds attention (buying, stock counts and transfers, the ledger and stock levels behind stock-outs, and the selling orders, shipments, reviews and till sessions, and the warehouse arrivals and pick shorts, and the Making tech packs, production orders and inspections; the putaway seed lives in stock-movements), so the screens see no records at all. */
const emptyBook = () => {
  for (const name of ["purchase-orders", "quote-requests", "samples", "requisitions", "contracts", "receipts", "money-landed-costs", "supplier-invoices", "returns", "stock-counts", "transfers", "stock-movements", "stock-levels", "sales-orders", "shipments", "reviews", "till-sessions", "arrivals", "pick-shorts", "tech-packs", "production-orders", "inspections", "money-settlements"]) localStorage.setItem(storeKey(name), "[]");
};

/** 0 overdue, 1 today, 2 weekday this week, 3 a later date. */
const rank = (meta: string) => (/Overdue since/.test(meta) ? 0 : /today/.test(meta) ? 1 : /Due (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/.test(meta) ? 2 : 3);

describe("NeedsAttention edges", () => {
  it("is sorted by deadline: overdue, then today, then this week, then later", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    const ranks = screen.getAllByRole("link").map((l) => rank(l.textContent ?? ""));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("every row names a person, never 'Nobody yet' (discovery §11.2)", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    expect(screen.queryAllByText(/Nobody yet/)).toHaveLength(0);
  });

  it("filters combine: who AND what", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    await choose("What", "Samples to approve");
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeGreaterThan(0));
    const samples = screen.getAllByRole("link").length;
    await choose("Who", "Kabir Menon");
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeLessThan(samples));
    for (const l of screen.getAllByRole("link")) {
      expect(l.textContent).toMatch(/Kabir Menon$/);
      expect(l).toHaveAttribute("href", expect.stringMatching(/^\/buying\/samples\//));
    }
  });

  it("filters that each match something can combine to nothing, which shows the empty state", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    await choose("Who", "Kabir Menon");
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeGreaterThan(0));
    await choose("What", "Quotes to award");
    expect(await screen.findByText("Nothing matches those filters.")).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("all three filters combine", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    await choose("Who", "Aditi Rao");
    await choose("How urgent", "Routine");
    await waitFor(() => expect(screen.queryAllByRole("link").length).toBeGreaterThan(0));
    await choose("What", "Late orders");
    expect(await screen.findByText("Nothing matches those filters.")).toBeInTheDocument();
  });

  it("going back to Everyone, Everything, Any restores the whole list", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    const total = screen.getAllByRole("link").length;
    // Someone who owns nothing (the auditor); Rajesh now owns the stock-outs of stores without a manager.
    await choose("Who", "Anil Mehta");
    await screen.findByText("Nothing matches those filters.");
    await choose("Who", "Everyone");
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(total));
  });

  it("the heading count equals the rows when unfiltered", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    const h = await screen.findByRole("heading", { level: 1, name: /things? needs? someone$/ });
    expect(Number(h.textContent!.match(/^\d+/)![0])).toBe(screen.getAllByRole("link").length);
  });

  it("with no data says nothing needs anyone and does not crash", async () => {
    emptyBook();
    // Money items (S6.23) come from payment runs and supplier bank changes too: no suppliers, no runs, nothing to post.
    for (const name of ["suppliers", "money-payment-runs", "money-settlements"]) localStorage.setItem(storeKey(name), "[]");
    render(<NeedsAttention />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "Nothing needs anyone right now" })).toBeInTheDocument();
    expect(screen.getByText("Nothing matches those filters.")).toBeInTheDocument();
  });
});

describe("BuyingOverview edges", () => {
  it("with no data shows zeros and empty tables without crashing", async () => {
    emptyBook();
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    render(<BuyingOverview />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: "Buying is on track" })).toBeInTheDocument();
    expect(screen.getByText("Nothing is overdue")).toBeInTheDocument();
    expect(screen.getByText("No order is late.")).toBeInTheDocument();
    expect(screen.getByText("No orders placed yet.")).toBeInTheDocument();
    expect(screen.getAllByText(/0 open orders/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/NaN|undefined/)).toBeNull();
  });

  it("the subtitle reads singular for one open order", async () => {
    emptyBook();
    const one = { id: "p1", createdAt: "t", updatedAt: "t", number: "PO-IN-000001", status: "sent", companyId: "co-in", supplierId: "sup-shree", deliverToId: "loc-hq", currency: "INR", fxRate: 1, paymentTerms: "", purpose: "x", ownerId: "usr-aditi", orderDate: "2026-12-01", lines: [{ id: "l", materialId: "m", qty: 10, uom: "m", rate: 10, taxPct: 0, tolerancePct: 0, dueDate: "2027-01-01", receivedQty: 0, invoicedQty: 0 }], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [] };
    localStorage.setItem(storeKey("purchase-orders"), JSON.stringify([one]));
    render(<BuyingOverview />, { wrapper: AppProviders });
    expect(await screen.findByText(/out on 1 open order,/)).toBeInTheDocument();
  });

  it("the late count tile matches the late table rows", async () => {
    render(<BuyingOverview />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Oldest first" });
    const rows = within(table).getAllByRole("row").length - 1;
    const h = screen.getByRole("heading", { level: 1 }).textContent!;
    expect(Number(h.match(/^\d+/)![0])).toBe(rows);
  });

  it("every pipeline tile and header link goes to a route that exists, with a known list group", async () => {
    render(<BuyingOverview />, { wrapper: AppProviders });
    const strip = await screen.findByRole("region", { name: "Where the orders are" });
    const links = [...within(strip).getAllByRole("link"), screen.getByRole("link", { name: "New purchase order" }), screen.getByRole("link", { name: "See who is waiting" })];
    expect(links.length).toBeGreaterThanOrEqual(8);
    const appDir = resolve(process.cwd(), "app/(console)");
    const groups = GROUPS.map((g) => g.value as string);
    for (const l of links) {
      const url = new URL(l.getAttribute("href")!, "http://x");
      expect(existsSync(`${appDir}${url.pathname}/page.tsx`), url.pathname).toBe(true);
      const group = url.searchParams.get("group");
      if (group) expect(groups).toContain(group);
    }
  });
});
