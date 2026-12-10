// S1.20.4b edges (ADR-030): the client-side area guard and the route → area map taken from nav.ts.
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { act, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, readUsers, saveUsers } from "@/src/data/users";

import { AreaGuard } from "./area-guard";
import { ConsoleShell } from "./console-shell";
import { areaForPath, nav } from "./nav";
import { RequireSignIn } from "./require-sign-in";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => router }));

const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const label = (area: string) => AREAS.find((a) => a.id === area)!.label;
const Strict = ({ children }: { children: ReactNode }) => <AppProviders strictSession>{children}</AppProviders>;

const guard = (userId: string | null, path: string, strict = false) => {
  if (userId) localStorage.setItem(SESSION_KEY, userId);
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: strict ? Strict : AppProviders },
  );
};

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
  router.replace.mockClear();
});

// Every page the menu knows: top-level items and the Buying sub-pages, each with the area it should map to.
const PAGES = nav.flatMap((i) => [
  [i.href, i.area] as const,
  ...(i.children ?? []).filter((c) => c.href !== i.href).map((c) => [c.href, c.area ?? i.area] as const),
]);
const BUYING_CHILDREN = nav.find((i) => i.href === "/buying")!.children!.filter((c) => c.href !== "/buying");

describe("areaForPath: the map comes from nav.ts", () => {
  it.each(PAGES)("%s → %s", (href, area) => {
    expect(areaForPath(href)).toEqual({ area, label: label(area) });
  });

  it.each(PAGES)("%s/ (trailing slash) → %s", (href, area) => {
    expect(areaForPath(`${href}/`)?.area).toBe(area);
    expect(areaForPath(`${href}//`)?.area).toBe(area);
  });

  it.each(BUYING_CHILDREN.map((c) => [c.href, c.area ?? "buying"] as const))("%s/view?id= and /edit?id= → %s", (href, area) => {
    expect(areaForPath(`${href}/view?id=x-1`)?.area).toBe(area);
    expect(areaForPath(`${href}/edit?id=x%2F1`)?.area).toBe(area);
    expect(areaForPath(`${href}/new`)?.area).toBe(area);
  });

  it.each(PAGES)("%s?q=1 (query string) → %s", (href, area) => {
    expect(areaForPath(`${href}?q=1`)?.area).toBe(area);
  });

  it("the Buying reports query string does not fall back to Buying", () => {
    expect(areaForPath("/buying/reports?from=2026-01-01&to=2026-12-31")?.area).toBe("reports");
  });

  it("a sibling that only shares a prefix with Buying reports stays in Buying", () => {
    expect(areaForPath("/buying/reportsx")?.area).toBe("buying");
  });

  it.each(["/", "", "/sign-in", "/sign-in/", "/unknown", "/todayx", "/buyingx/reports", "/reportsx"])("%j is outside the menu", (p) => {
    expect(areaForPath(p)).toBeUndefined();
  });

  it("every nav area has a label in AREAS (no undefined label in the access page)", () => {
    for (const [href] of PAGES) expect(areaForPath(href)?.label, href).toEqual(expect.any(String));
  });
});

describe("AreaGuard: every role × every page against canSee", () => {
  const CASES = ROLES.flatMap((r) =>
    PAGES.map(([href, area]) => [r.id, href, area, canSee({ role: r.id, status: "active" }, area)] as const),
  );

  it.each(CASES)("%s at %s (%s) → allowed=%s", (role, href, area, ok) => {
    guard(idFor(role), href);
    if (ok) {
      expect(screen.getByText("the page")).toBeInTheDocument();
      expect(screen.queryByText(/You don't have access/)).not.toBeInTheDocument();
    } else {
      expect(screen.getByText(`You don't have access to ${label(area)}.`)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
      expect(screen.queryByText("the page")).not.toBeInTheDocument();
    }
  });

  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id, status: "active" }, "reports")] as const))(
    "%s at a Buying reports record-style URL → allowed=%s",
    (role, ok) => {
      guard(idFor(role), "/buying/reports/");
      expect(screen.queryByText("the page") !== null).toBe(ok);
    },
  );

  it.each(ROLES.map((r) => r.id))("%s: a path outside the menu passes", (role) => {
    guard(idFor(role), "/not-a-page");
    expect(screen.getByText("the page")).toBeInTheDocument();
  });
});

describe("the auditor everywhere", () => {
  it.each(PAGES)("auditor at %s (%s)", (href, area) => {
    guard(idFor("auditor"), href);
    const ok = canSee({ role: "auditor", status: "active" }, area);
    expect(screen.queryByText("the page") !== null).toBe(ok);
  });
});

describe("signed out and switched off", () => {
  it.each(PAGES)("strict session, nobody signed in: %s is not shown", (href) => {
    guard(null, href, true);
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it("the console layout sends a signed-out visitor to /sign-in and renders nothing", async () => {
    vi.mocked(usePathname).mockReturnValue("/buying/suppliers");
    render(
      <RequireSignIn>
        <ConsoleShell>
          <p>the page</p>
        </ConsoleShell>
      </RequireSignIn>,
      { wrapper: Strict },
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
  });

  it("a switched-off account is sent to /sign-in, not shown the page", async () => {
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === "usr-farah" ? { ...u, status: "inactive" } : u))));
    localStorage.setItem(SESSION_KEY, "usr-farah");
    vi.mocked(usePathname).mockReturnValue("/money");
    render(
      <RequireSignIn>
        <ConsoleShell>
          <p>the page</p>
        </ConsoleShell>
      </RequireSignIn>,
      { wrapper: Strict },
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
});

describe("inside the console shell", () => {
  const shell = (userId: string, path: string) => {
    localStorage.setItem(SESSION_KEY, userId);
    vi.mocked(usePathname).mockReturnValue(path);
    return render(
      <ConsoleShell>
        <p>the page</p>
      </ConsoleShell>,
      { wrapper: Strict },
    );
  };

  it("the sidebar stays when the page is refused, and the access page sits in main", () => {
    shell(idFor("designer"), "/money");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("You don't have access to Money.");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it("a demotion in another tab refuses the open page on the next render, sidebar still there", async () => {
    shell("usr-farah", "/money/");
    expect(screen.getByText("the page")).toBeInTheDocument();
    act(() => saveUsers(readUsers().map((u) => (u.id === "usr-farah" ? { ...u, role: "warehouse" } : u))));
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });

  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id, status: "active" }, "reports")] as const))(
    "%s: the Buying sub-menu lists Reports only when Reports is visible (%s)",
    (role, ok) => {
      shell(idFor(role), "/buying/suppliers");
      const hasBuyingReports = screen.queryAllByRole("link").some((a) => a.getAttribute("href") === "/buying/reports");
      expect(hasBuyingReports).toBe(ok);
    },
  );
});

describe("static export safety", () => {
  it("the guard is a client component that uses no server-only API", () => {
    const src = readFileSync(join(process.cwd(), "src", "shell", "area-guard.tsx"), "utf8");
    expect(src.trimStart().startsWith('"use client"')).toBe(true);
    expect(src).not.toMatch(/next\/headers|server-only|\bredirect\(|\bnotFound\(|cookies\(/);
  });
});
