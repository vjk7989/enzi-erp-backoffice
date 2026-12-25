import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { Sidebar } from "@/src/shell/sidebar";

import { NeedsAttention } from "./needs-attention";
import { TodayScreen } from "./today";

vi.mock("next/navigation", () => ({ usePathname: () => "/today", useRouter: () => ({ push: vi.fn() }) }));

// The badge loads after the menu (E37.3): have its code ready, and wait for it in badgeFor.
beforeAll(() => import("@/src/shell/today-count"));
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
});
afterEach(() => vi.useRealTimers());

const SELLING_STORES = ["sales-orders", "shipments", "reviews", "till-sessions"];
const BUYING_STORES = ["supplier-invoices", "returns", "receipts", "money-landed-costs", "purchase-orders"];
const empty = (names: string[]) => {
  for (const n of names) localStorage.setItem(`enzi:v${n === "purchase-orders" ? 2 : 1}:${n}`, "[]");
};

/** The Today badge for a user once the queue has loaded ("" when nothing is to go). */
async function badgeFor(userId: string, firstName: string): Promise<number> {
  localStorage.setItem(SESSION_KEY, userId);
  render(
    <>
      <Sidebar />
      <TodayScreen />
    </>,
    { wrapper: AppProviders },
  );
  await screen.findByRole("heading", { level: 1, name: `Good afternoon, ${firstName}` });
  await waitFor(() => expect(screen.queryByText(/^\d+ done · \d+ for later · \d+ to go$/) ?? screen.queryByRole("heading", { level: 2, name: "Nothing needs you right now." })).not.toBeNull());
  const badge = () => screen.getByRole("link", { name: /^Today/ }).textContent!.replace(/^Today/, "");
  if (screen.queryByText(/ · [1-9]\d* to go$/)) await waitFor(() => expect(badge()).not.toBe(""));
  const text = badge();
  cleanup();
  return text === "" ? 0 : Number(text);
}

/** How many badge items the selling stores add for a user: the badge with the seed minus the badge with the selling stores emptied. */
async function sellingShare(userId: string, firstName: string, pre: string[] = []) {
  empty(pre);
  const withSelling = await badgeFor(userId, firstName);
  empty(SELLING_STORES);
  const without = await badgeFor(userId, firstName);
  return withSelling - without;
}

describe("the Today badge per user on the seed (10 Dec 2026)", () => {
  it("Neha (support) has exactly the 4 failed deliveries and 2 negative reviews", async () => {
    expect(await badgeFor("usr-neha", "Neha")).toBe(6);
  });
  it("Farah (finance) with the buying stores emptied has exactly the one till difference and its posting exception", async () => {
    // Without the buying stores the seeded customs transfer has no cost and cannot post either; the ledger goes too to keep that out.
    empty([...BUYING_STORES, "stock-movements", "money-settlements"]);
    // The short till (ses-seed-13) also cannot post: cash is below the float (S6.23 posting-exception, finance's).
    expect(await badgeFor("usr-farah", "Farah")).toBe(2);
  });
  it("Farah with the till sessions emptied too has nothing: both items come from the short till", async () => {
    empty([...BUYING_STORES, "stock-movements", "till-sessions", "money-settlements"]);
    expect(await badgeFor("usr-farah", "Farah")).toBe(0);
  });
  it("Rajesh (warehouse) gets the 19 late shipments", async () => {
    expect(await sellingShare("usr-rajesh", "Rajesh")).toBe(19);
  });
  it("Priya (store) gets none of the selling items", async () => {
    expect(await sellingShare("usr-priya", "Priya")).toBe(0);
  });
  it("the founder and the auditor see all 26 selling items, plus the till close that cannot post", async () => {
    // 26 selling kinds + 1 posting-exception (S6.23) that exists only because of the short till in the selling stores.
    expect(await sellingShare("usr-sujith", "Sujith")).toBe(27);
    localStorage.clear();
    expect(await sellingShare("usr-anil", "Anil")).toBe(27);
  });
});

describe("Needs attention 'What' filter for the selling kinds", () => {
  const choose = async (label: string, option: string) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };
  const cases: [string, number, RegExp][] = [
    ["Shipments running late", 19, /^\/selling\/orders\/view\?id=/],
    ["Failed deliveries", 4, /^\/selling\/shipments\/view\?id=/],
    ["Negative reviews", 2, /^\/selling\/customers\/view\?id=/],
    ["Till differences", 1, /^\/selling\/till-sessions\/view\?id=/],
  ];
  for (const [label, n, href] of cases) {
    it(`"${label}" lists exactly its ${n} item(s), each linked to its record`, async () => {
      render(<NeedsAttention />, { wrapper: AppProviders });
      await screen.findAllByRole("link");
      await choose("What", label);
      await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(n));
      for (const l of screen.getAllByRole("link")) expect(l.getAttribute("href")).toMatch(href);
    });
  }
  it("with the selling stores emptied, each selling kind says nothing matches", async () => {
    empty(SELLING_STORES);
    render(<NeedsAttention />, { wrapper: AppProviders });
    await screen.findAllByRole("link");
    for (const [label] of cases) {
      await choose("What", label);
      expect(await screen.findByText("Nothing matches those filters.")).toBeInTheDocument();
    }
  });
});
