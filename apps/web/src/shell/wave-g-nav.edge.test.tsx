// S-G.1 edges: Promotions and Customer cases in the Selling menu, by role.
import { canSee } from "@enzi/domain/access";
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { render, screen } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";

import { areaForPath, findNav, nav } from "./nav";
import { Sidebar } from "./sidebar";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }));

const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const sidebarAs = (role: UserRole, path: string) => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};
const NEW: [string, string][] = [
  ["Promotions", "/selling/promotions"],
  ["Customer cases", "/selling/cases"],
];
const selling = () => nav.find((i) => i.area === "selling")!;
const menu = () => screen.getByRole("navigation", { name: "Main" });

beforeEach(() => localStorage.clear());

describe("the two new Selling nav children", () => {
  it("sit after Customers and members and before Tax invoices, in that order", () => {
    const hrefs = selling().children!.map((c) => c.href);
    const at = hrefs.indexOf("/selling/customers");
    expect(hrefs.slice(at, at + 4)).toEqual(["/selling/customers", "/selling/promotions", "/selling/cases", "/selling/tax-invoices"]);
  });

  it.each(NEW)("%s (%s) resolves via findNav and belongs to Selling, appearing once in the menu", (label, href) => {
    expect(findNav(href)?.child?.label).toBe(label);
    expect(areaForPath(href)).toEqual({ area: "selling", label: "Selling" });
    expect(areaForPath(`${href}?id=X`)?.area).toBe("selling");
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    expect(all.filter((h) => h === href)).toHaveLength(1);
  });

  it("neither child carries its own area gate (they follow Selling's visibility)", () => {
    for (const [, href] of NEW) expect(selling().children!.find((c) => c.href === href)!.area).toBeUndefined();
  });

  it("near-miss paths are not the new children", () => {
    expect(findNav("/selling/promotion")?.child?.href).not.toBe("/selling/promotions");
    expect(findNav("/selling/case")?.child?.href).not.toBe("/selling/cases");
  });
});

describe("who sees them in the sidebar", () => {
  const CASES = USER_ROLES.map((r) => [r, canSee({ role: r, status: "active" }, "selling")] as const);

  it.each(CASES)("%s at /selling/promotions → links shown: %s", (role, shown) => {
    sidebarAs(role, "/selling/promotions");
    for (const [label, href] of NEW) {
      expect(menu().querySelectorAll(`a[href="${href}"]`), `${role} ${label}`).toHaveLength(shown ? 1 : 0);
    }
  });

  it.each(["store", "support", "auditor"] as const)("%s (no promotion.manage for some) still sees both links once at /selling/cases", (role) => {
    sidebarAs(role, "/selling/cases");
    expect(screen.getByRole("link", { name: "Promotions" })).toHaveAttribute("href", "/selling/promotions");
    expect(screen.getByRole("link", { name: "Customer cases" })).toHaveAttribute("href", "/selling/cases");
  });

  it("at /selling/cases only Customer cases is the current page", () => {
    sidebarAs("founder", "/selling/cases");
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/selling/cases");
  });

  it("outside Selling the children are collapsed, even for the founder", () => {
    sidebarAs("founder", "/today");
    for (const [, href] of NEW) expect(menu().querySelectorAll(`a[href="${href}"]`), href).toHaveLength(0);
  });
});
