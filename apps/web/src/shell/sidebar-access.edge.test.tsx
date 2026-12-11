// S1.20.2/S1.20.3 edges: what each role sees in the menu, and the auditor's Settings (ADR-030).
import { canSee } from "@enzi/domain/access";
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { cleanup, render, screen } from "@testing-library/react";

import SettingsPage from "@/app/(console)/settings/page";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { RolesPage } from "@/src/modules/settings/roles-page";
import { UsersPage } from "@/src/modules/settings/users-page";

import { groupLabels, nav } from "./nav";
import { Sidebar } from "./sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const as = (role: UserRole, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  return render(ui, { wrapper: AppProviders });
};
const menu = () => screen.getByRole("navigation", { name: "Main" });
const topLinks = () =>
  nav.filter((i) => screen.queryAllByRole("link").some((a) => a.getAttribute("href") === i.href)).map((i) => i.label);

beforeEach(() => localStorage.clear());

describe("menu by role", () => {
  it("every role in the seed has a demo account to test with", () => {
    for (const r of USER_ROLES) expect(seed.some((u) => u.role === r), r).toBe(true);
  });

  it.each(USER_ROLES)("%s: shows exactly the areas canSee allows", (role) => {
    as(role, <Sidebar />);
    const user = { role, status: "active" as const };
    expect(topLinks()).toEqual(nav.filter((i) => canSee(user, i.area)).map((i) => i.label));
  });

  it.each(USER_ROLES)("%s: a group label shows only when the group has a visible item", (role) => {
    as(role, <Sidebar />);
    const user = { role, status: "active" as const };
    for (const [group, label] of Object.entries(groupLabels)) {
      if (!label) continue;
      const anyVisible = nav.some((i) => i.group === group && canSee(user, i.area));
      // "Selling" is both a group label and a link label; count paragraphs only.
      const shown = Array.from(menu().querySelectorAll("p")).some((p) => p.textContent === label);
      expect(shown, `${role} ${label}`).toBe(anyVisible);
    }
  });

  // S3.1.1: the auditor now reads Selling too. S4.1.1 (ADR-035 d1): and Warehouse, read-only.
  it("the auditor sees Buying, Stock, Warehouse, Selling, Money and Reports and not Making", () => {
    as("auditor", <Sidebar />);
    expect(topLinks()).toEqual(expect.arrayContaining(["Today", "Buying", "Stock", "Warehouse", "Selling", "Money", "Reports", "Settings"]));
    for (const hidden of ["Making"]) expect(topLinks()).not.toContain(hidden);
  });

  it.each(["sourcing", "designer", "qc"] as const)("%s still does not see Selling, not even as a group label", (role) => {
    as(role, <Sidebar />);
    expect(topLinks()).not.toContain("Selling");
    expect(menu()).not.toHaveTextContent("Selling");
  });

  it("the designer has no Company group label at all", () => {
    as("designer", <Sidebar />);
    expect(Array.from(menu().querySelectorAll("p")).map((p) => p.textContent)).not.toContain("Company");
  });

  it("a hidden area is gone from the DOM, not just visually hidden", () => {
    as("warehouse", <Sidebar />);
    expect(menu().querySelector('a[href="/money"]')).toBeNull();
    expect(menu().querySelector('a[href="/making"]')).toBeNull();
    cleanup();
    as("designer", <Sidebar />);
    expect(menu().querySelector('a[href="/selling"]')).toBeNull();
    expect(menu().querySelector('a[href^="/selling/"]')).toBeNull();
  });
});

describe("the auditor in Settings has no action buttons", () => {
  it("Settings: no reset button, a plain sentence instead", () => {
    as("auditor", <SettingsPage />);
    expect(screen.queryByRole("button", { name: "Reset demo data" })).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("Your role cannot reset the demo data.")).toBeInTheDocument();
  });

  it("Users: the list without any control", () => {
    as("auditor", <UsersPage />);
    expect(screen.getByText("Sujith")).toBeInTheDocument();
    for (const name of ["Add a person", "Switch off", "Switch on", "Reset password"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryAllByRole("combobox", { name: /^Role for / })).toHaveLength(0);
  });

  it("Roles and permissions: no button at all", () => {
    as("auditor", <RolesPage />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
