// S2.1.2 edges: the store manager and the auditor in the shell (area guard, menu, sign-in) and the locations links
// (plan S2.1.2, ADR-030, ADR-032).
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { render, screen, waitFor } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, checkCredentials, readUsers, saveUsers } from "@/src/data/users";

import { AreaGuard } from "./area-guard";
import { ConsoleShell } from "./console-shell";
import { editHref, recordHref } from "./links";
import { areaForPath, nav } from "./nav";
import { RequireSignIn } from "./require-sign-in";
import { Sidebar } from "./sidebar";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }));

const PRIYA = "usr-priya";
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
const topLinks = () =>
  nav.filter((i) => screen.queryAllByRole("link").some((a) => a.getAttribute("href") === i.href)).map((i) => i.label);

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("links: kind locations lives under Stock", () => {
  it("view and edit go to /stock/locations", () => {
    expect(recordHref("locations", "loc-store-bandra")).toBe("/stock/locations/view?id=loc-store-bandra");
    expect(editHref("locations", "loc-store-bandra")).toBe("/stock/locations/edit?id=loc-store-bandra");
  });

  it("an id that is not URL safe is encoded and round-trips", () => {
    const id = "loc a/b&c=d?#";
    const href = recordHref("locations", id);
    expect(href.startsWith("/stock/locations/view?id=")).toBe(true);
    expect(new URL(href, "http://x").searchParams.get("id")).toBe(id);
    expect(new URL(editHref("locations", id), "http://x").searchParams.get("id")).toBe(id);
  });

  it("an empty id still points at the Stock view", () => {
    expect(recordHref("locations", "")).toBe("/stock/locations/view?id=");
  });

  it("other kinds stay under Buying", () => {
    expect(recordHref("suppliers", "s1")).toBe("/buying/suppliers/view?id=s1");
    expect(editHref("materials", "m1")).toBe("/buying/materials/edit?id=m1");
  });
});

describe("route → area for Stock locations", () => {
  it.each(["/stock/locations", "/stock/locations/", "/stock/locations/new", "/stock/locations/view?id=x", "/stock/locations/edit?id=x%2F1"])(
    "%s is in Stock",
    (p) => expect(areaForPath(p)?.area).toBe("stock"),
  );

  it.each(["/stocks", "/stocklocations"])("%s is outside the menu", (p) => expect(areaForPath(p)).toBeUndefined());

  it("the Stock menu item has a Locations child at /stock/locations", () => {
    const stock = nav.find((i) => i.href === "/stock")!;
    expect(stock.children?.map((c) => c.href)).toContain("/stock/locations");
  });
});

describe("a store manager opening areas by URL", () => {
  it.each([
    ["/buying", "buying"],
    ["/buying/purchase-orders", "buying"],
    ["/buying/purchase-orders/view?id=po-in-000212", "buying"],
    ["/buying/suppliers/new", "buying"],
    ["/buying/reports", "reports"],
    ["/warehouse", "warehouse"],
    ["/money", "money"],
    ["/making", "making"],
  ])("%s → the access page for %s", (path, area) => {
    guard(PRIYA, path);
    expect(screen.getByText(`You don't have access to ${label(area)}.`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  // S3.1.1: the store manager gains Selling.
  it.each(["/today", "/needs-attention", "/stock", "/stock/locations", "/stock/locations/edit?id=loc-store-bandra", "/settings", "/selling", "/selling/till"])(
    "%s is allowed",
    (path) => {
      guard(PRIYA, path);
      expect(screen.getByText("the page")).toBeInTheDocument();
    },
  );

  it("inside the console the sidebar stays and Buying is refused in main", () => {
    inConsole(PRIYA, "/buying/purchase-orders");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("You don't have access to Buying.");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
});

describe("the store manager's menu", () => {
  it("shows exactly Today, Needs attention, Stock, Selling, Staff and Settings", () => {
    localStorage.setItem(SESSION_KEY, PRIYA);
    vi.mocked(usePathname).mockReturnValue("/today");
    render(<Sidebar />, { wrapper: AppProviders });
    expect(topLinks()).toEqual(["Today", "Needs attention", "Stock", "Selling", "Staff", "Settings"]);
  });

  it("names her and her role line in the user card", () => {
    localStorage.setItem(SESSION_KEY, PRIYA);
    vi.mocked(usePathname).mockReturnValue("/today");
    render(<Sidebar />, { wrapper: AppProviders });
    expect(screen.getByText("Priya Nair")).toBeInTheDocument();
    expect(screen.getByText("Store")).toBeInTheDocument();
  });

  it("at /stock/locations the Locations link is the one current page", () => {
    localStorage.setItem(SESSION_KEY, PRIYA);
    vi.mocked(usePathname).mockReturnValue("/stock/locations");
    render(<Sidebar />, { wrapper: AppProviders });
    const cur = screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/stock/locations");
  });
});

describe("the store manager signed in at her home store", () => {
  it("signs in with the demo password; her account carries the Bandra store as home", () => {
    const r = checkCredentials("  PRIYA@enzi.example ", "store-demo");
    expect(r.ok).toBe(true);
    expect(r.ok && r.user.role).toBe("store");
    expect(r.ok && r.user.locationId).toBe("loc-store-bandra");
  });

  it("the home location survives a save of the user list (schema keeps locationId)", () => {
    saveUsers(readUsers());
    expect(readUsers().find((u) => u.id === PRIYA)?.locationId).toBe("loc-store-bandra");
  });

  it("a wrong password is refused like any other", () => {
    expect(checkCredentials("priya@enzi.example", "Store-demo").ok).toBe(false);
    expect(checkCredentials("priya@enzi.example", "").ok).toBe(false);
  });

  it("an account without a home location is still valid (only some people work from one)", () => {
    expect(readUsers().find((u) => u.id === "usr-sujith")?.locationId).toBeUndefined();
  });
});

describe("an inactive store manager", () => {
  const switchOff = () =>
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === PRIYA ? { ...u, status: "inactive" } : u))));

  it("cannot sign in", () => {
    switchOff();
    const r = checkCredentials("priya@enzi.example", "store-demo");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/switched off/);
  });

  it.each(["/stock/locations", "/today", "/settings"])("a saved session at %s is sent to /sign-in and shown nothing", async (path) => {
    switchOff();
    inConsole(PRIYA, path);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
});

describe("the auditor and Stock", () => {
  it("sees Stock in the menu and may open the locations pages", () => {
    expect(canSee({ role: "auditor" }, "stock")).toBe(true);
    guard(idFor("auditor"), "/stock/locations/view?id=loc-bhiwandi");
    expect(screen.getByText("the page")).toBeInTheDocument();
  });
});

describe("every role at /stock/locations, driven from ROLES", () => {
  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id }, "stock")] as const))("%s → allowed=%s", (role, ok) => {
    guard(idFor(role), "/stock/locations");
    expect(screen.queryByText("the page") !== null).toBe(ok);
    if (!ok) expect(screen.getByText("You don't have access to Stock.")).toBeInTheDocument();
  });

  it("every role has a demo account in the seed", () => {
    for (const r of ROLES) expect(seed.some((u) => u.role === r.id), r.id).toBe(true);
  });
});
