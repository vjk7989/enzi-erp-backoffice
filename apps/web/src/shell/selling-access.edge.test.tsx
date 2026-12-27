// S3.1.1 edges: the support role, the Selling menu and its links in the shell (plan S3.1.1, ADR-030 + addenda, ADR-034 d8).
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, checkCredentials, readUsers } from "@/src/data/users";
import { RolesPage } from "@/src/modules/settings/roles-page";

import { AreaGuard } from "./area-guard";
import { ConsoleShell } from "./console-shell";
import { areaForPath, findNav, nav } from "./nav";
import { RequireSignIn } from "./require-sign-in";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }));

const NEHA = "usr-neha";
const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const label = (area: string) => AREAS.find((a) => a.id === area)!.label;
const Strict = ({ children }: { children: ReactNode }) => <AppProviders strictSession>{children}</AppProviders>;

const guard = (userId: string, path: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: AppProviders },
  );
};
const inConsole = (userId: string, path: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <RequireSignIn>
      <ConsoleShell>
        <p>the page</p>
      </ConsoleShell>
    </RequireSignIn>,
    { wrapper: Strict },
  );
};
const sidebarAs = (userId: string, path = "/today") => {
  localStorage.setItem(SESSION_KEY, userId);
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};
const topLinks = () =>
  nav.filter((i) => screen.queryAllByRole("link").some((a) => a.getAttribute("href") === i.href)).map((i) => i.label);

const SELLING_CHILDREN: [string, string][] = [
  ["Overview", "/selling"],
  ["Orders", "/selling/orders"],
  ["Shipments", "/selling/shipments"],
  ["Customer returns", "/selling/customer-returns"],
  ["Till", "/selling/till"],
  ["Till sessions", "/selling/till-sessions"],
  ["Business customers", "/selling/business-customers"],
  ["Business orders", "/selling/business-orders"],
  ["Customers and members", "/selling/customers"],
  ["Promotions", "/selling/promotions"],
  ["Customer cases", "/selling/cases"],
  ["Tax invoices", "/selling/tax-invoices"],
  ["Sales targets", "/selling/targets"],
  ["Sales reports", "/selling/reports"],
];
const selling = () => nav.find((i) => i.area === "selling")!;

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("the demo support account (AC 1)", () => {
  it("Neha Kulkarni is in the seed once, active, as support", () => {
    const neha = seed.filter((u) => u.id === NEHA);
    expect(neha).toHaveLength(1);
    expect(neha[0]).toMatchObject({ name: "Neha Kulkarni", role: "support", email: "neha@enzi.example", status: "active" });
    expect(seed.filter((u) => u.role === "support")).toHaveLength(1);
  });

  it("there are 10 demo accounts with unique ids and emails, one per role", () => {
    expect(seed).toHaveLength(10);
    expect(new Set(seed.map((u) => u.id)).size).toBe(10);
    expect(new Set(seed.map((u) => u.email.toLowerCase())).size).toBe(10);
    expect(seed.map((u) => u.role).sort()).toEqual(ROLES.map((r) => r.id).sort());
  });

  it("signs in with support-demo, any email case and spaces around", () => {
    const r = checkCredentials("  NEHA@Enzi.Example ", "support-demo");
    expect(r.ok).toBe(true);
    expect(r.ok && r.user.id).toBe(NEHA);
    expect(r.ok && r.user.role).toBe("support");
  });

  it.each([["a wrong password", "store-demo"], ["different case", "Support-demo"], ["a trailing space", "support-demo "], ["empty", ""]])(
    "is refused with %s",
    (_, pw) => expect(checkCredentials("neha@enzi.example", pw).ok).toBe(false),
  );

  it("survives the stored user list (readUsers parses her)", () => {
    expect(readUsers().find((u) => u.id === NEHA)?.role).toBe("support");
  });
});

describe("the support menu (AC 2)", () => {
  it("shows exactly Today, Needs attention, Stock, Selling and Settings", () => {
    sidebarAs(NEHA);
    expect(topLinks()).toEqual(["Today", "Needs attention", "Stock", "Selling", "Settings"]);
  });

  it("names her and the role line 'Customer service' in the user card", () => {
    sidebarAs(NEHA);
    expect(screen.getByText("Neha Kulkarni")).toBeInTheDocument();
    expect(screen.getByText("Customer service")).toBeInTheDocument();
  });

  it("has no link into Buying, Warehouse, Making, Money or Reports", () => {
    sidebarAs(NEHA);
    const menu = screen.getByRole("navigation", { name: "Main" });
    for (const href of ["/buying", "/warehouse", "/making", "/money", "/reports"]) {
      expect(menu.querySelector(`a[href="${href}"]`), href).toBeNull();
      expect(menu.querySelector(`a[href^="${href}/"]`), href).toBeNull();
    }
  });
});

describe("support opening areas by URL", () => {
  it.each([
    ["/buying", "buying"],
    ["/buying/purchase-orders", "buying"],
    ["/buying/purchase-orders/view?id=po-in-000212", "buying"],
    ["/buying/reports", "reports"],
    ["/warehouse", "warehouse"],
    ["/making", "making"],
    ["/money", "money"],
    ["/reports", "reports"],
  ])("%s → the access page for %s", (path, area) => {
    guard(NEHA, path);
    expect(screen.getByText(`You don't have access to ${label(area)}.`)).toBeInTheDocument();
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it.each(["/today", "/needs-attention", "/stock", "/stock/levels", "/settings", ...SELLING_CHILDREN.map(([, h]) => h), "/selling/orders/view?id=ENZ-100245"])(
    "%s is allowed",
    (path) => {
      guard(NEHA, path);
      expect(screen.getByText("the page")).toBeInTheDocument();
    },
  );

  it("inside the console the sidebar stays and Buying is refused in main", () => {
    inConsole(NEHA, "/buying/purchase-orders");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("You don't have access to Buying.");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
});

describe("an inactive support user", () => {
  const switchOff = () =>
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === NEHA ? { ...u, status: "inactive" } : u))));

  it("cannot sign in", () => {
    switchOff();
    const r = checkCredentials("neha@enzi.example", "support-demo");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/switched off/);
  });

  it.each(["/selling", "/selling/orders", "/today", "/stock"])("a saved session at %s is sent to /sign-in and shown nothing", async (path) => {
    switchOff();
    inConsole(NEHA, path);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
});

describe("Selling by role at /selling/orders, driven from ROLES", () => {
  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id }, "selling")] as const))("%s → allowed=%s", (role, ok) => {
    guard(idFor(role), "/selling/orders");
    expect(screen.queryByText("the page") !== null).toBe(ok);
    if (!ok) expect(screen.getByText("You don't have access to Selling.")).toBeInTheDocument();
  });

  it("the allowed set is exactly founder, finance, warehouse, store, support and auditor", () => {
    expect(ROLES.filter((r) => canSee({ role: r.id }, "selling")).map((r) => r.id).sort()).toEqual(
      ["auditor", "finance", "founder", "store", "support", "warehouse"],
    );
  });

  it.each(["warehouse", "store", "auditor", "finance"] as const)("%s sees Selling in the menu", (role) => {
    sidebarAs(idFor(role));
    expect(topLinks()).toContain("Selling");
  });
});

describe("the Selling nav children (AC 4)", () => {
  it("are exactly the eleven (S-G.1 adds Promotions and Customer cases), in order, with the spec's labels and paths", () => {
    expect(selling().href).toBe("/selling");
    expect(selling().children!.map((c) => [c.label, c.href])).toEqual(SELLING_CHILDREN);
  });

  it("each path appears once across the whole menu", () => {
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    for (const [, h] of SELLING_CHILDREN.slice(1)) expect(all.filter((x) => x === h), h).toHaveLength(1);
  });

  it.each(SELLING_CHILDREN)("%s (%s) resolves to the Selling item via findNav", (lbl, href) => {
    const m = findNav(href);
    expect(m?.item.area).toBe("selling");
    expect(m?.child?.label).toBe(lbl);
  });

  it.each(SELLING_CHILDREN.map(([, h]) => h))("%s belongs to the Selling area (no child overrides it)", (href) => {
    expect(areaForPath(href)).toEqual({ area: "selling", label: "Selling" });
  });

  it("the Selling Reports child stays in Selling, not the company Reports area", () => {
    expect(areaForPath("/selling/reports")?.area).toBe("selling");
    expect(areaForPath("/reports")?.area).toBe("reports");
  });

  it("at /selling/till the Till link is the one current page (not Till sessions)", () => {
    sidebarAs(NEHA, "/selling/till");
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/selling/till");
  });

  it.each(["founder", "finance", "auditor"] as const)("%s at /selling: no two sidebar links share a name", (role) => {
    sidebarAs(idFor(role), "/selling");
    const menu = screen.getByRole("navigation", { name: "Main" });
    const names = within(menu).getAllByRole("link").map((a) => a.textContent!.replace(/\s*\d+$/, "").trim());
    expect(names).toContain("Sales reports");
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it("support's menu shows every Selling child link once", () => {
    sidebarAs(NEHA, "/selling/orders");
    const menu = screen.getByRole("navigation", { name: "Main" });
    for (const [, href] of SELLING_CHILDREN.slice(1)) expect(menu.querySelectorAll(`a[href="${href}"]`), href).toHaveLength(1);
  });
});

describe("areaForPath for /selling paths with query, hash and odd slashes", () => {
  it.each([
    "/selling",
    "/selling/",
    "/selling?x=1",
    "/selling#top",
    "/selling/orders?id=ENZ-100245",
    "/selling/orders/view?id=a%2Fb#lines",
    "/selling/tax-invoices/print?id=INV%23001",
    "/selling//orders",
    "/selling/customer-returns/",
    "/selling/till-sessions#s-1",
  ])("%s is in Selling", (p) => expect(areaForPath(p)?.area).toBe("selling"));

  it.each(["/sellings", "/sellingorders", "/sell", "/Selling"])("%s is outside the menu", (p) => expect(areaForPath(p)).toBeUndefined());

  it("a query that mentions another area does not move the path", () => {
    expect(areaForPath("/selling/orders?next=/buying")?.area).toBe("selling");
    expect(areaForPath("/buying?next=/selling")?.area).toBe("buying");
  });
});

describe("Settings › Roles and permissions (AC 6)", () => {
  it("lists 10 roles, Customer service among them, and a support column in the matrix", () => {
    render(<RolesPage />);
    const roles = screen.getByRole("heading", { name: "Roles" }).closest("section")!;
    expect(roles.querySelectorAll("dt")).toHaveLength(10);
    expect(within(roles).getByText("Customer service")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(11);
  });

  it("the Selling group lists the ten actions with the spec's ticks", () => {
    render(<RolesPage />);
    const row = (text: string) => screen.getByText(text).closest("tr")!;
    const ticks = (text: string) => within(row(text)).queryAllByLabelText(/can$/).map((e) => e.getAttribute("aria-label"));
    const groups = Array.from(document.querySelectorAll('th[scope="rowgroup"]')).map((t) => t.textContent);
    expect(groups.filter((g) => g === "Selling")).toHaveLength(1);
    expect(ticks("Take an order for a customer")).toEqual(["Founder can", "Customer service can"]);
    expect(ticks("Sell at the till")).toEqual(["Founder can", "Store manager can"]);
    expect(ticks("Review till sessions")).toEqual(["Founder can", "Finance can"]);
  });
});

describe("the removed Membership rules page (E38.7)", () => {
  it("is not in the founder's menu, while Customers and members stays", () => {
    sidebarAs("usr-sujith", "/selling/customers");
    const menu = screen.getByRole("navigation", { name: "Main" });
    expect(within(menu).getByRole("link", { name: "Customers and members" })).toHaveAttribute("aria-current", "page");
    expect(within(menu).queryByRole("link", { name: /membership/i })).toBeNull();
    expect(menu.querySelector('a[href^="/selling/membership"]')).toBeNull();
  });

  it("is not found by the founder's search, while a customer is", async () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<Topbar onMenu={() => {}} />, { wrapper: AppProviders });
    const type = (value: string) => fireEvent.change(screen.getByRole("searchbox", { name: /^Search/ }), { target: { value } });
    act(() => screen.getByRole("searchbox", { name: /^Search/ }).focus()); // results open only for a focused box
    type("Anika Sharma");
    // The search code loads on first use, which is slow on a busy machine.
    expect((await screen.findAllByRole("option", { name: /Anika Sharma/ }, { timeout: 10_000 })).length).toBeGreaterThan(0);
    type("membership rules");
    expect(await screen.findByText(/^Nothing matches/, undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByRole("option")).toBeNull();
  }, 30_000);
});
