// S4.1.1 edges: Warehouse in the menu, the access page by role, the ten nav children (plan S4.1.1 AC 1, 2, 4; ADR-035 d1; E33.5 adds Expected arrivals).
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, readUsers } from "@/src/data/users";
import { RolesPage } from "@/src/modules/settings/roles-page";

import { AreaGuard } from "./area-guard";
import { ConsoleShell } from "./console-shell";
import { areaForPath, findNav, nav } from "./nav";
import { RequireSignIn } from "./require-sign-in";
import { Sidebar } from "./sidebar";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }));

const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const Strict = ({ children }: { children: ReactNode }) => <AppProviders strictSession>{children}</AppProviders>;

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
const inConsole = (role: UserRole, path: string) => {
  localStorage.setItem(SESSION_KEY, idFor(role));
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
const sidebarAs = (role: UserRole, path = "/today") => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};
const menu = () => screen.getByRole("navigation", { name: "Main" });
const topLinks = () =>
  nav.filter((i) => screen.queryAllByRole("link").some((a) => a.getAttribute("href") === i.href)).map((i) => i.label);
const switchOff = (role: UserRole) =>
  localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === idFor(role) ? { ...u, status: "inactive" } : u))));

// Written out from the spec, not read back from nav.ts.
const CHILDREN: [string, string][] = [
  ["Overview", "/warehouse"],
  ["My tasks", "/warehouse/tasks"],
  ["Expected arrivals", "/warehouse/expected"],
  ["Arrivals", "/warehouse/arrivals"],
  ["Put away", "/warehouse/putaway"],
  ["Transfer picks", "/warehouse/transfer-batches"],
  ["Online picks", "/warehouse/order-picks"],
  ["Manifests", "/warehouse/manifests"],
  ["Labels", "/warehouse/labels"],
  ["Reports", "/warehouse/reports"],
];
const HREFS = CHILDREN.map(([, h]) => h);
// S4.2.6 fix round 1: sourcing reads Warehouse too.
const ALLOWED: UserRole[] = ["founder", "sourcing", "qc", "warehouse", "auditor"];
const DENIED: UserRole[] = ["designer", "finance", "store", "support", "hr"];
const warehouse = () => nav.find((i) => i.area === "warehouse")!;

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("Warehouse in the menu, by role (AC 1)", () => {
  it("allowed + denied cover every role once", () => {
    expect([...ALLOWED, ...DENIED].sort()).toEqual([...USER_ROLES].sort());
  });

  it.each(USER_ROLES.map((r) => [r, ALLOWED.includes(r)] as const))("%s → Warehouse link shown=%s", (role, shown) => {
    sidebarAs(role);
    expect(topLinks().includes("Warehouse")).toBe(shown);
    expect(menu().querySelectorAll('a[href="/warehouse"]')).toHaveLength(shown ? 1 : 0);
  });

  it.each(DENIED)("%s has no link at all into /warehouse, even inside another module", (role) => {
    sidebarAs(role, "/stock");
    expect(menu().querySelector('a[href="/warehouse"]')).toBeNull();
    expect(menu().querySelector('a[href^="/warehouse/"]')).toBeNull();
  });

  // S5.1 (ADR-044): the auditor now also reads Making, which sits between Warehouse and Selling.
  it("the auditor sees Warehouse between Stock and Making, then Selling", () => {
    sidebarAs("auditor");
    expect(topLinks()).toEqual(["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Making", "Selling", "Money", "Reports", "Settings"]);
  });

  it.each(["qc", "warehouse"] as const)("%s keeps the Operations group with Warehouse in it", (role) => {
    sidebarAs(role);
    expect(Array.from(menu().querySelectorAll("p")).map((p) => p.textContent)).toContain("Operations");
    expect(topLinks()).toContain("Warehouse");
  });
});

describe("Warehouse children in the sidebar (AC 2)", () => {
  it.each(ALLOWED)("%s at /warehouse/arrivals: all ten children, in order, once each", (role) => {
    sidebarAs(role, "/warehouse/arrivals");
    const wh = menu().querySelector('a[href="/warehouse"]')!.closest("li")!;
    const kids = within(wh.querySelector("ul")!).getAllByRole("link");
    expect(kids.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(CHILDREN);
  });

  it("the children stay hidden outside /warehouse", () => {
    sidebarAs("warehouse", "/stock");
    for (const h of HREFS.slice(1)) expect(menu().querySelector(`a[href="${h}"]`), h).toBeNull();
  });

  it("/warehousex does not open the Warehouse children", () => {
    sidebarAs("founder", "/warehousex");
    expect(menu().querySelector('a[href="/warehouse/tasks"]')).toBeNull();
  });

  it.each(HREFS)("at %s exactly one link is the current page, and it is that child", (href) => {
    sidebarAs("warehouse", href);
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", href);
  });

  it("at a record page under /warehouse the children show and no child claims to be current", () => {
    sidebarAs("warehouse", "/warehouse/arrivals/view");
    expect(menu().querySelector('a[href="/warehouse/tasks"]')).not.toBeNull();
    expect(screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page")).toHaveLength(0);
  });

  it("at /warehouse/transfer-batches the Stock Transfers link is not current (and not shown)", () => {
    sidebarAs("warehouse", "/warehouse/transfer-batches");
    expect(menu().querySelector('a[href="/stock/transfers"]')).toBeNull();
  });
});

describe("the Warehouse nav config (AC 2)", () => {
  it("is one item, area warehouse, href /warehouse, in Operations, right after Stock", () => {
    const items = nav.filter((i) => i.label === "Warehouse");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ area: "warehouse", href: "/warehouse", group: "operations" });
    const labels = nav.map((i) => i.label);
    expect(labels.indexOf("Warehouse")).toBe(labels.indexOf("Stock") + 1);
  });

  it("the children are exactly the ten, in order", () => {
    expect(warehouse().children!.map((c) => [c.label, c.href])).toEqual(CHILDREN);
  });

  it("no Warehouse child overrides the area (all stay in warehouse, Reports included)", () => {
    for (const c of warehouse().children!) expect(c.area, c.href).toBeUndefined();
  });

  it("no href appears twice across the whole menu, apart from each module's Overview alias", () => {
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).filter((c) => c.href !== i.href).map((c) => c.href)]);
    expect(all.filter((h, i) => all.indexOf(h) !== i)).toEqual([]);
  });

  it("no two children of one module share a label", () => {
    for (const i of nav) {
      const labels = (i.children ?? []).map((c) => c.label);
      expect(new Set(labels).size, i.label).toBe(labels.length);
    }
  });

  it.each(CHILDREN)("%s (%s) resolves to the Warehouse item via findNav", (label, href) => {
    const m = findNav(href);
    expect(m?.item.area).toBe("warehouse");
    expect(m?.child?.label).toBe(label);
  });

  it.each(HREFS)("%s belongs to the warehouse area", (href) => {
    expect(areaForPath(href)).toEqual({ area: "warehouse", label: "Warehouse" });
  });

  it.each(["/warehouse/", "/warehouse?x=1", "/warehouse#top", "/warehouse//arrivals", "/warehouse/arrivals/view?id=a%2Fb#x", "/warehouse/reports/"])(
    "%s is in Warehouse",
    (p) => expect(areaForPath(p)?.area).toBe("warehouse"),
  );

  it.each(["/warehouses", "/warehousearrivals", "/Warehouse", "/ware"])("%s is outside the menu", (p) => expect(areaForPath(p)).toBeUndefined());

  it("Warehouse Reports stays in warehouse; company /reports stays in reports", () => {
    expect(areaForPath("/warehouse/reports")?.area).toBe("warehouse");
    expect(areaForPath("/reports")?.area).toBe("reports");
  });
});

describe("existing /stock and /selling links are unchanged", () => {
  it("Stock keeps its fourteen children (E7.5 adds Bundles and Conversions)", () => {
    expect(nav.find((i) => i.area === "stock")!.children!.map((c) => c.href)).toEqual([
      "/stock", "/stock/styles", "/stock/bundles", "/stock/locations", "/stock/transfers", "/stock/moves", "/stock/adjustments",
      "/stock/conversions", "/stock/counts", "/stock/levels", "/stock/replenishment", "/stock/inspection", "/stock/rolls", "/stock/reports",
    ]);
  });

  it("Selling keeps its children (plus Promotions and Customer cases from S-G.1)", () => {
    expect(nav.find((i) => i.area === "selling")!.children!.map((c) => c.href)).toEqual([
      "/selling", "/selling/orders", "/selling/shipments", "/selling/customer-returns", "/selling/till", "/selling/till-sessions",
      "/selling/business-customers", "/selling/business-orders", "/selling/customers", "/selling/promotions", "/selling/cases", "/selling/tax-invoices", "/selling/targets", "/selling/reports",
    ]);
  });

  it.each(["/stock/transfers", "/stock/locations", "/selling/shipments", "/selling/orders"])("%s still belongs to its own area", (p) => {
    expect(areaForPath(p)?.area).toBe(p.split("/")[1]);
  });
});

describe("opening each Warehouse page by URL (AC 1)", () => {
  const CASES = HREFS.flatMap((h) => USER_ROLES.map((r) => [h, r, ALLOWED.includes(r)] as const));

  it.each(CASES)("%s as %s → allowed=%s", (path, role, ok) => {
    guard(role, path);
    expect(screen.queryByText("the page") !== null).toBe(ok);
    if (!ok) expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
  });

  it.each(DENIED)("%s gets the access page for a Warehouse record link too", (role) => {
    guard(role, "/warehouse/manifests/view?id=MAN%2F1");
    expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
  });

  it("inside the console a store user keeps the sidebar and sees the access page in main", () => {
    inConsole("store", "/warehouse/tasks");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("You don't have access to Warehouse.");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it("inside the console the auditor reads the page", () => {
    inConsole("auditor", "/warehouse/arrivals");
    expect(screen.getByRole("main")).toHaveTextContent("the page");
  });
});

describe("inactive users of the Warehouse roles", () => {
  it.each(ALLOWED)("an inactive %s with a saved session at /warehouse/tasks is sent to /sign-in and shown nothing", async (role) => {
    switchOff(role);
    inConsole(role, "/warehouse/tasks");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it.each(ALLOWED)("canSee says no for an inactive %s", (role) => {
    expect(canSee({ role, status: "inactive" }, "warehouse")).toBe(false);
  });
});

describe("Settings › Roles and permissions (accepted deviation: unchanged)", () => {
  it("has no Warehouse group, because the area has no actions", () => {
    render(<RolesPage />);
    const groups = Array.from(document.querySelectorAll('th[scope="rowgroup"]')).map((t) => t.textContent);
    expect(groups).not.toContain("Warehouse");
    expect(groups.length).toBeGreaterThan(0);
  });

  it("still lists the nine roles and the Warehouse role", () => {
    render(<RolesPage />);
    const roles = screen.getByRole("heading", { name: "Roles" }).closest("section")!;
    expect(roles.querySelectorAll("dt")).toHaveLength(ROLES.length);
    expect(within(roles).getByText("Warehouse")).toBeInTheDocument();
  });

  it("the warehouse area is still an AREAS entry (so it shows the moment it gets actions)", () => {
    expect(AREAS.some((a) => a.id === "warehouse")).toBe(true);
  });

  it("the auditor sees no button on the page", () => {
    localStorage.setItem(SESSION_KEY, idFor("auditor"));
    render(<RolesPage />, { wrapper: AppProviders });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
