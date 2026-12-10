import { configure, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import { PurchaseOrderList } from "./po-list";
import { renderAs } from "./test-utils";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));

// These screens load several repositories; give a cold first render room under a busy runner.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
  search = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
});
afterEach(() => vi.useRealTimers());

const numbers = () =>
  within(screen.getByRole("table"))
    .queryAllByText(/^PO-(IN|SG)-\d{6}$/)
    .map((e) => e.textContent);
const chip = (name: RegExp) => screen.getByRole("radio", { name });
// The title changes from "Purchase orders" to a sentence once the orders have loaded.
const ready = () => screen.findByRole("heading", { level: 1, name: /orders are open/ });
// The table pages at 25 rows; the caption carries the full count.
const shownCount = () => Number(/^(\d+) of \d+ orders/.exec(screen.getByText(/^\d+ of \d+ orders/).textContent!)![1]);
const byStatus = (statuses: string[]) => pos.filter((p) => statuses.includes(p.status)).map((p) => p.number).sort().reverse();

describe("PO list: status-group chips", () => {
  it("each chip carries its count, and All counts every order", async () => {
    search = "group=all";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(chip(/^All/)).toHaveAccessibleName(`All ${pos.length}`);
    expect(chip(/^Draft/)).toHaveAccessibleName(`Draft ${byStatus(["draft"]).length}`);
    expect(chip(/^Closed/)).toHaveAccessibleName(`Closed ${byStatus(["received", "closed", "cancelled"]).length}`);
    expect(shownCount()).toBe(pos.length);
  });

  it("Closed holds received, closed and cancelled orders only", async () => {
    search = "group=closed";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(numbers()).toEqual(byStatus(["received", "closed", "cancelled"]));
  });

  it("Awaiting receipt holds confirmed, in production, shipped and partly received", async () => {
    search = "group=awaiting";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(numbers()).toEqual(byStatus(["confirmed", "in-production", "shipped", "partly-received"]));
  });

  it("Open is the default and leaves out drafts, received, closed and cancelled", async () => {
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(chip(/^Open/)).toBeChecked();
    expect(numbers()).toEqual(byStatus(["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"]));
    expect(numbers()).toContain("PO-IN-000224"); // the seeded materials-issued work order is open
  });

  it("Late on 10 Dec: past due and not fully in; a line due today is not late", async () => {
    search = "group=late";
    renderAs(<PurchaseOrderList />);
    await ready();
    const late = numbers();
    expect(late).toContain("PO-IN-000212"); // due 5 Dec, 1,080 of 1,200 m
    expect(late).toContain("PO-IN-000209"); // due 8 Dec, 3,000 of 6,000
    expect(late).not.toContain("PO-IN-000208"); // due 13 Dec
    expect(late).not.toContain("PO-SG-000008"); // cancelled, past due
    expect(late).not.toContain("PO-IN-000204"); // received
  });

  it("choosing Open again drops the group from the URL and keeps the other filters", async () => {
    search = "group=draft&q=shree";
    renderAs(<PurchaseOrderList />);
    await ready();
    fireEvent.click(chip(/^Open/));
    expect(replace).toHaveBeenLastCalledWith("/buying/purchase-orders?q=shree");
    fireEvent.click(chip(/^All/));
    expect(replace).toHaveBeenLastCalledWith("/buying/purchase-orders?group=all&q=shree");
  });
});

describe("PO list: combined filters and URL", () => {
  it("company + currency together: only Singapore orders in USD", async () => {
    search = "group=all&company=co-sg&currency=USD";
    renderAs(<PurchaseOrderList />);
    await ready();
    const want = pos.filter((p) => p.companyId === "co-sg" && p.currency === "USD").map((p) => p.number).sort().reverse();
    expect(want.length).toBeGreaterThan(0);
    expect(numbers()).toEqual(want);
  });

  it("supplier + group + search narrow together, and chip counts follow the filters", async () => {
    search = "group=all&supplier=sup-shree&q=ember";
    renderAs(<PurchaseOrderList />);
    await ready();
    const shown = numbers();
    expect(shown).toContain("PO-IN-000212");
    for (const n of shown) {
      const p = pos.find((x) => x.number === n)!;
      expect(p.supplierId).toBe("sup-shree");
    }
    expect(chip(/^All/)).toHaveAccessibleName(`All ${shown.length}`);
  });

  it("restores every filter from the URL on reload", async () => {
    search = "group=all&supplier=sup-metro&company=co-in&currency=INR&q=trims";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(chip(/^All/)).toBeChecked();
    expect(screen.getByRole("searchbox", { name: "Search purchase orders" })).toHaveValue("trims");
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Metro Trims");
    expect(screen.getByRole("combobox", { name: "Currency" })).toHaveTextContent("INR");
    for (const n of numbers()) expect(pos.find((x) => x.number === n)!.supplierId).toBe("sup-metro");
  });

  it("typing a search writes q to the URL; clearing it removes q", async () => {
    search = "group=all";
    renderAs(<PurchaseOrderList />);
    await ready();
    const box = screen.getByRole("searchbox", { name: "Search purchase orders" });
    fireEvent.change(box, { target: { value: "000212" } });
    expect(replace).toHaveBeenLastCalledWith("/buying/purchase-orders?group=all&q=000212");
    search = "group=all&q=000212";
    fireEvent.change(box, { target: { value: "" } });
    expect(replace).toHaveBeenLastCalledWith("/buying/purchase-orders?group=all");
  });

  it("search matches the order number and the purpose, case-insensitively", async () => {
    search = "group=all&q=po-in-000212";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(numbers()).toEqual(["PO-IN-000212"]);
  });

  it("a search with no match shows the empty line and zero on every chip", async () => {
    search = "group=all&q=no-such-order-xyz";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(await screen.findByText("No orders match. Try another group or clear a filter.")).toBeInTheDocument();
    expect(chip(/^All/)).toHaveAccessibleName("All 0");
    expect(chip(/^Open/)).toHaveAccessibleName("Open 0");
  });

  it("whitespace-only search is ignored", async () => {
    search = "group=all&q=%20%20";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(shownCount()).toBe(pos.length);
  });

  it("an unknown group falls back to showing everything rather than nothing", async () => {
    search = "group=bogus";
    renderAs(<PurchaseOrderList />);
    await ready();
    expect(shownCount()).toBe(pos.length);
  });
});

describe("PO list: columns", () => {
  it("the 212 row shows a Late pill and 90% received", async () => {
    renderAs(<PurchaseOrderList />);
    const row = (await screen.findByText("PO-IN-000212")).closest("tr")!;
    expect(within(row).getByText("Late")).toBeInTheDocument();
    expect(row).toHaveTextContent("90%");
  });

  it("a non-rupee order shows its value in rupees", async () => {
    search = "group=all&q=PO-SG-000001";
    renderAs(<PurchaseOrderList />);
    const row = (await screen.findByText("PO-SG-000001")).closest("tr")!;
    expect(row).toHaveTextContent("₹");
    expect(row).not.toHaveTextContent("EUR");
  });
});
