// S5.1 edges: Making in the menu by role, its nine children (Job work added in E18.4, Work in progress in E19.3, Leftover at factories in E34.7, Defect types in E32.1, Corrective actions in E32.5), the access page (plan S5.1 AC 1, 2; ADR-044).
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
  ["Production", "/making"],
  ["Job work", "/making/job-work"],
  ["Work in progress", "/making/wip"],
  ["Leftover at factories", "/making/leftovers"],
  ["Tech packs", "/making/tech-packs"],
  ["Inspections", "/making/inspections"],
  ["Defect types", "/making/defects"],
  ["Corrective actions", "/making/actions"],
  ["Factory scorecard", "/making/factories"],
];
const HREFS = CHILDREN.map(([, h]) => h);
const ALLOWED: UserRole[] = ["founder", "sourcing", "designer", "qc", "auditor"];
const DENIED: UserRole[] = ["finance", "warehouse", "store", "support", "hr"];
const making = () => nav.find((i) => i.area === "making")!;

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("the Making nav config (AC 2)", () => {
  it("is one item, area making, href /making, in Operations, right after Warehouse and before Selling", () => {
    const items = nav.filter((i) => i.label === "Making");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ area: "making", href: "/making", group: "operations" });
    const labels = nav.map((i) => i.label);
    expect(labels.indexOf("Making")).toBe(labels.indexOf("Warehouse") + 1);
    expect(labels.indexOf("Selling")).toBe(labels.indexOf("Making") + 1);
  });

  it("the children are exactly the nine, in order", () => {
    expect(making().children!.map((c) => [c.label, c.href])).toEqual(CHILDREN);
  });

  it("no Making child overrides the area", () => {
    for (const c of making().children!) expect(c.area, c.href).toBeUndefined();
  });

  it("each Making href appears once across the whole menu, apart from /making as item + Production child", () => {
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    expect(all.filter((h) => h === "/making")).toHaveLength(2);
    for (const h of HREFS.slice(1)) expect(all.filter((x) => x === h), h).toHaveLength(1);
  });

  it.each(CHILDREN)("%s (%s) resolves to the Making item via findNav", (label, href) => {
    const m = findNav(href);
    expect(m?.item.area).toBe("making");
    expect(m?.child?.label).toBe(label);
  });

  it.each(HREFS)("%s belongs to the making area", (href) => {
    expect(areaForPath(href)).toEqual({ area: "making", label: "Making" });
  });

  it.each(["/making/", "/making?x=1", "/making//tech-packs", "/making/tech-packs/view?id=TP%2F1#x", "/making/production-orders/view?id=1", "/making/inspections/"])(
    "%s is in Making",
    (p) => expect(areaForPath(p)?.area).toBe("making"),
  );

  it.each(["/makings", "/makingtech-packs", "/Making", "/make"])("%s is outside the menu", (p) => expect(areaForPath(p)).toBeUndefined());

  it.each(["/making/tech-pack", "/making/inspection", "/making/factory", "/making/tech-packs/"])("%s is not a Making child via findNav", (p) => {
    expect(findNav(p)).toBeUndefined();
  });
});

describe("Making in the menu, by role (AC 1, 2)", () => {
  it("allowed + denied cover every role once", () => {
    expect([...ALLOWED, ...DENIED].sort()).toEqual([...USER_ROLES].sort());
  });

  it.each(USER_ROLES.map((r) => [r, ALLOWED.includes(r)] as const))("%s → Making link shown=%s", (role, shown) => {
    sidebarAs(role);
    expect(menu().querySelectorAll('a[href="/making"]')).toHaveLength(shown ? 1 : 0);
  });

  it.each(DENIED)("%s has no link into /making even while at a Making path", (role) => {
    sidebarAs(role, "/making/tech-packs");
    expect(menu().querySelector('a[href="/making"]')).toBeNull();
    expect(menu().querySelector('a[href^="/making/"]')).toBeNull();
  });

  it.each(ALLOWED)("%s at /making/inspections: all nine children, in order, once each", (role) => {
    sidebarAs(role, "/making/inspections");
    const li = menu().querySelector('a[href="/making/tech-packs"]')!.closest("ul")!;
    const kids = within(li).getAllByRole("link");
    expect(kids.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(CHILDREN);
  });

  it("the children stay hidden outside /making", () => {
    sidebarAs("founder", "/stock");
    for (const h of HREFS.slice(1)) expect(menu().querySelector(`a[href="${h}"]`), h).toBeNull();
  });

  it("/makingx does not open the Making children", () => {
    sidebarAs("founder", "/makingx");
    expect(menu().querySelector('a[href="/making/tech-packs"]')).toBeNull();
  });

  it.each(HREFS.slice(1))("at %s exactly one link is the current page, and it is that child", (href) => {
    sidebarAs("founder", href);
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", href);
  });

  it("at a record page under /making no child claims to be current", () => {
    sidebarAs("founder", "/making/tech-packs/view");
    expect(menu().querySelector('a[href="/making/inspections"]')).not.toBeNull();
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur.map((a) => a.getAttribute("href"))).not.toContain("/making/inspections");
    expect(cur.map((a) => a.getAttribute("href"))).not.toContain("/making/factories");
  });
});

describe("the access page for Making (AC 1)", () => {
  it.each(USER_ROLES.flatMap((r) => HREFS.map((h) => [r, h, ALLOWED.includes(r)] as const)))("%s at %s → page shown=%s", (role, path, ok) => {
    guard(role, path);
    expect(screen.queryByText("the page") !== null).toBe(ok);
    if (!ok) expect(screen.getByText("You don't have access to Making.")).toBeInTheDocument();
  });

  it("the auditor opens a Making record link (read-only area access)", () => {
    guard("auditor", "/making/inspections/view?id=INS%2F1");
    expect(screen.getByText("the page")).toBeInTheDocument();
  });

  it.each(DENIED)("%s gets the access page for a Making record link too", (role) => {
    guard(role, "/making/tech-packs/view?id=TP%2F1");
    expect(screen.getByText("You don't have access to Making.")).toBeInTheDocument();
  });
});
