// S6.1 edges: Money in the menu by role, its thirteen children, the access page (plan S6.1 AC 1, 2; ADR-053; E33.5 adds Claims).
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";

import { AreaGuard } from "./area-guard";
import { areaForPath, findNav, nav } from "./nav";
import { Sidebar } from "./sidebar";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }));

const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const sidebarAs = (role: UserRole, path = "/today") => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};
const guard = (role: UserRole, path: string) => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: AppProviders },
  );
};
const menu = () => screen.getByRole("navigation", { name: "Main" });

// Written out from the spec, not read back from nav.ts.
const CHILDREN: [string, string][] = [
  ["Overview", "/money"],
  ["Journals", "/money/journals"],
  ["Periods", "/money/periods"],
  ["Books", "/money/books"],
  ["Payables", "/money/payables"],
  ["Receivables", "/money/receivables"],
  ["Payment runs", "/money/payment-runs"],
  ["Claims", "/money/claims"],
  ["Bank and cash", "/money/bank"],
  ["Landed cost", "/money/landed-costs"],
  ["Intercompany", "/money/intercompany"],
  ["Store money", "/money/store-money"],
  ["Reports", "/money/reports"],
];
const HREFS = CHILDREN.map(([, h]) => h);
const ALLOWED: UserRole[] = ["founder", "finance", "auditor"];
const DENIED: UserRole[] = ["sourcing", "designer", "qc", "warehouse", "store", "support", "hr"];
const money = () => nav.find((i) => i.area === "money")!;

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("the Money nav config (AC 2)", () => {
  it("is one item, area money, href /money, in Company, right after Selling and before Reports", () => {
    const items = nav.filter((i) => i.label === "Money");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ area: "money", href: "/money", group: "company" });
    const labels = nav.map((i) => i.label);
    expect(labels.indexOf("Money")).toBe(labels.indexOf("Selling") + 1);
    expect(labels.indexOf("Reports")).toBe(labels.indexOf("Money") + 1);
  });

  it("the children are exactly the thirteen, in order", () => {
    expect(money().children!.map((c) => [c.label, c.href])).toEqual(CHILDREN);
  });

  it("no Money child overrides the area", () => {
    for (const c of money().children!) expect(c.area, c.href).toBeUndefined();
  });

  it("each Money href appears once across the whole menu, apart from /money as item + Overview child", () => {
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    expect(all.filter((h) => h === "/money")).toHaveLength(2);
    for (const h of HREFS.slice(1)) expect(all.filter((x) => x === h), h).toHaveLength(1);
  });

  it("Money Reports (/money/reports) is distinct from the top-level Reports (/reports)", () => {
    expect(areaForPath("/money/reports")?.area).toBe("money");
    expect(areaForPath("/reports")?.area).toBe("reports");
  });

  it.each(CHILDREN)("%s (%s) resolves to the Money item via findNav", (label, href) => {
    const m = findNav(href);
    expect(m?.item.area).toBe("money");
    expect(m?.child?.label).toBe(label);
  });

  it.each(HREFS)("%s belongs to the money area", (href) => {
    expect(areaForPath(href)).toEqual({ area: "money", label: "Money" });
  });

  it.each(["/money/", "/money?x=1", "/money//journals", "/money/journals/view?id=JV%2F1#x", "/money/payment-runs/edit?id=1", "/money/landed-costs/"])(
    "%s is in Money",
    (p) => expect(areaForPath(p)?.area).toBe("money"),
  );

  it.each(["/moneys", "/moneyjournals", "/Money", "/mon"])("%s is outside the menu", (p) => expect(areaForPath(p)).toBeUndefined());

  it.each(["/money/journal", "/money/payment-run", "/money/landed-cost", "/money/period", "/money/journals/"])("%s is not a Money child via findNav", (p) => {
    expect(findNav(p)).toBeUndefined();
  });
});

describe("Money in the menu, by role (AC 1, 2)", () => {
  it("allowed + denied cover every role once", () => {
    expect([...ALLOWED, ...DENIED].sort()).toEqual([...USER_ROLES].sort());
  });

  it.each(USER_ROLES.map((r) => [r, ALLOWED.includes(r)] as const))("%s → Money link shown=%s", (role, shown) => {
    sidebarAs(role);
    expect(menu().querySelectorAll('a[href="/money"]')).toHaveLength(shown ? 1 : 0);
  });

  it.each(DENIED)("%s has no link into /money even while at a Money path", (role) => {
    sidebarAs(role, "/money/journals");
    expect(menu().querySelector('a[href="/money"]')).toBeNull();
    expect(menu().querySelector('a[href^="/money/"]')).toBeNull();
  });

  it.each(ALLOWED)("%s at /money/payment-runs: all thirteen children, in order, once each", (role) => {
    sidebarAs(role, "/money/payment-runs");
    const ul = menu().querySelector('a[href="/money/journals"]')!.closest("ul")!;
    const kids = within(ul).getAllByRole("link");
    expect(kids.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(CHILDREN);
  });

  it("the children stay hidden outside /money", () => {
    sidebarAs("founder", "/selling");
    for (const h of HREFS.slice(1)) expect(menu().querySelector(`a[href="${h}"]`), h).toBeNull();
  });

  it("/moneyx does not open the Money children", () => {
    sidebarAs("founder", "/moneyx");
    expect(menu().querySelector('a[href="/money/journals"]')).toBeNull();
  });

  it.each(HREFS.slice(1))("at %s exactly one link is the current page, and it is that child", (href) => {
    sidebarAs("finance", href);
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", href);
  });

  it("at a record page under /money no list child claims to be current", () => {
    sidebarAs("founder", "/money/journals/view");
    expect(menu().querySelector('a[href="/money/periods"]')).not.toBeNull();
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("href"));
    for (const h of HREFS.slice(2)) expect(cur, h).not.toContain(h);
  });
});

describe("the access page for Money (AC 1)", () => {
  it.each(USER_ROLES.flatMap((r) => HREFS.map((h) => [r, h, ALLOWED.includes(r)] as const)))("%s at %s → page shown=%s", (role, path, ok) => {
    guard(role, path);
    expect(screen.queryByText("the page") !== null).toBe(ok);
    if (!ok) expect(screen.getByText("You don't have access to Money.")).toBeInTheDocument();
  });

  it("the auditor opens a Money record link (read-only area access)", () => {
    guard("auditor", "/money/journals/view?id=JV%2F1");
    expect(screen.getByText("the page")).toBeInTheDocument();
  });

  it.each(DENIED)("%s gets the access page for a Money record link too", (role) => {
    guard(role, "/money/payment-runs/view?id=PR%2F1");
    expect(screen.getByText("You don't have access to Money.")).toBeInTheDocument();
  });
});
