import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { NeedsAttention } from "./needs-attention";
import { BuyingOverview } from "./overview";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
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

describe("NeedsAttention", () => {
  it("lists everything that waits on someone, soonest deadline first, with the owner named", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: /things need someone$/ })).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(5);
    expect(screen.getAllByText(/· Aditi Rao$/).length).toBeGreaterThan(0);
    const deadlines = links.map((l) => l.textContent ?? "");
    expect(deadlines[0]).toMatch(/Overdue since/);
  });

  it("filters by who, what and how urgent", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    const total = screen.getAllByRole("link").length;

    await choose("Who", "Kabir Menon");
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeLessThan(total));
    for (const l of screen.getAllByRole("link")) expect(l.textContent).toMatch(/Kabir Menon$/);

    await choose("Who", "Everyone");
    await choose("What", "Quotes to award");
    await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(1));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/buying/quotes/compare?id=rfq-001");

    await choose("What", "Everything");
    await choose("How urgent", "Urgent");
    await waitFor(() => expect(screen.getAllByRole("link").length).toBeLessThan(total));
    for (const l of screen.getAllByRole("link")) expect(l.textContent).toMatch(/Late|Contract|Coming back/);
  });

  it("says so when the filters match nothing", async () => {
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    await choose("Who", "Anil Mehta");
    expect(await screen.findByText("Nothing matches those filters.")).toBeInTheDocument();
  });
});

describe("BuyingOverview", () => {
  it("shows the KPI tiles, the pipeline with links, the late orders and the top suppliers", async () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    render(<BuyingOverview />, { wrapper: AppProviders });
    expect(await screen.findByRole("heading", { level: 1, name: /orders? (is|are) late$/ })).toBeInTheDocument();
    for (const label of ["Open order value", "Late orders", "Awaiting a decision", "Committed this season"]) expect(screen.getAllByText(label).length).toBeGreaterThan(0);

    const strip = screen.getByRole("region", { name: "Where the orders are" });
    const href = (name: RegExp) => within(strip).getByRole("link", { name }).getAttribute("href");
    expect(href(/Requisitions/)).toBe("/buying/requisitions");
    expect(href(/Quotes/)).toBe("/buying/quotes");
    expect(href(/Sent or confirmed/)).toBe("/buying/purchase-orders?status=sent,materials-issued,confirmed");
    expect(href(/In production/)).toBe("/buying/purchase-orders?status=in-production");
    expect(href(/Shipped/)).toBe("/buying/purchase-orders?status=shipped");
    expect(href(/Received/)).toBe("/buying/purchase-orders?status=partly-received,received");

    expect(screen.getByRole("table", { name: "Oldest first" })).toBeInTheDocument();
    const spend = screen.getByRole("table", { name: "Top suppliers by spend, in rupees" });
    expect(within(spend).getAllByRole("row").length).toBeGreaterThan(1);
    expect(screen.getByRole("link", { name: "New purchase order" })).toHaveAttribute("href", "/buying/purchase-orders/new");
  });

  it("a late order row opens the order", async () => {
    render(<BuyingOverview />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Oldest first" });
    const link = within(table).getAllByRole("link")[0];
    fireEvent.click(link.closest("tr")!);
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/purchase-orders\//));
  });
});
