// E39.1 edges: what HR reaches by address and in the menu, and what the roles page can never give away.
import { ACTIONS, AREAS, can, canSee } from "@enzi/domain/access";
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";

import CountPage from "@/app/(handheld)/m/count/page";
import PickPage from "@/app/(handheld)/m/pick/page";
import PutawayPage from "@/app/(handheld)/m/putaway/page";
import ReceiveGoodsPage from "@/app/(handheld)/m/receive-goods/page";
import ReceivePage from "@/app/(handheld)/m/receive/page";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { ROLE_PERMISSIONS_KEY, readRights } from "@/src/data/role-permissions";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, checkCredentials, readUsers } from "@/src/data/users";
import { RoleEdit } from "@/src/modules/settings/role-edit";
import { RolesPage } from "@/src/modules/settings/roles-page";

import { AreaGuard } from "./area-guard";
import { Sidebar } from "./sidebar";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/today"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-devika");
});

const guard = (path: string) => {
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: AppProviders },
  );
};

describe("HR by address", () => {
  it.each([
    ["/money", "Money"],
    ["/money/journals/view?id=JV%2F1", "Money"],
    ["/money/bank/", "Money"],
    ["/money//payment-runs", "Money"],
    ["/buying", "Buying"],
    ["/buying/purchase-orders/view?id=po-in-000212", "Buying"],
    ["/buying/reports", "Reports"],
    ["/reports", "Reports"],
    ["/selling", "Selling"],
    ["/selling/customers", "Selling"],
    ["/stock", "Stock"],
    ["/stock/adjustments/new", "Stock"],
    ["/making", "Making"],
    ["/making/tech-packs", "Making"],
    ["/warehouse", "Warehouse"],
    ["/warehouse/tasks#x", "Warehouse"],
  ])("%s is refused", (path, label) => {
    guard(path);
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
    expect(screen.getByText(`You don't have access to ${label}.`)).toBeInTheDocument();
  });

  it.each(["/today", "/needs-attention", "/settings"])("%s opens", (path) => {
    guard(path);
    expect(screen.getByText("the page")).toBeInTheDocument();
  });

  it.each<[string, ComponentType, string]>([
    ["/m/receive", ReceivePage, "You can't receive transfers."],
    ["/m/receive-goods", ReceiveGoodsPage, "You can't receive goods."],
    ["/m/putaway", PutawayPage, "You can't put stock away here."],
    ["/m/pick", PickPage, "You can't pick."],
    ["/m/count", CountPage, "You can't count stock."],
  ])("the handheld page %s is refused", async (_path, Page, sentence) => {
    render(<Page />, { wrapper: AppProviders });
    expect(await screen.findByText(sentence)).toBeInTheDocument();
  });

  it("the menu has Today, Needs attention, Staff and Settings only (Payroll comes with its screen)", () => {
    vi.mocked(usePathname).mockReturnValue("/today");
    render(<Sidebar />, { wrapper: AppProviders });
    const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/today", "/needs-attention", "/staff", "/settings"]);
  });
});

describe("the roles page and stored rows", () => {
  const FIXED = [
    ["area", "payroll"],
    ["action", "pay.manage"],
    ["action", "pay.approve"],
    ["action", "trip.topUp"],
  ] as const;
  const stamp = "2026-12-27T00:00:00.000Z";
  const forge = () =>
    localStorage.setItem(
      ROLE_PERMISSIONS_KEY,
      JSON.stringify(USER_ROLES.flatMap((role) => FIXED.map(([kind, key]) => ({ id: `${role}:${kind}:${key}`, role, kind, key, allowed: true, createdAt: stamp, updatedAt: stamp })))),
    );
  const ticks = (name: string) => within(screen.getByText(name).closest("tr")!).queryAllByLabelText(/ can$/).map((e) => e.getAttribute("aria-label"));

  it("rows written into the browser by hand give nobody a salary right, in the rules and in the table", () => {
    forge();
    expect(readRights()).toHaveLength(40); // the forged rows are really read: 10 roles × 4 rights
    const who = (test: (role: UserRole) => boolean) => USER_ROLES.filter(test);
    expect(who((role) => canSee({ role }, "payroll"))).toEqual(["founder", "hr"]);
    expect(who((role) => can({ role }, "pay.manage"))).toEqual(["founder", "hr"]);
    expect(who((role) => can({ role }, "pay.approve"))).toEqual(["founder"]);
    expect(who((role) => can({ role }, "trip.topUp"))).toEqual(["founder"]);
    render(<RolesPage />);
    expect(ticks("Keep pay and make payroll runs")).toEqual(["Founder can", "HR can"]);
    expect(ticks("Approve and pay payroll")).toEqual(["Founder can"]);
    expect(ticks("Raise a trip allowance")).toEqual(["Founder can"]);
  });

  it.each([
    ["Finance", false],
    ["HR", true],
  ])("the four boxes are locked for %s and say why, even over forged rows", async (role, keepsPay) => {
    forge();
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<RoleEdit />, { wrapper: AppProviders });
    const box = (name: string) => screen.getByLabelText(name, { selector: '[type="checkbox"], [role="checkbox"]' });
    await waitFor(() => expect(box("See Reports")).toBeEnabled());
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Role" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: role }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Role" })).toHaveTextContent(role));
    for (const [name, ticked, why] of [
      ["See Payroll", keepsPay, "Only the founder and HR see salaries."],
      ["Keep pay and make payroll runs", keepsPay, "Only the founder and HR see salaries."],
      ["Approve and pay payroll", false, "Only the founder can do this."],
      ["Raise a trip allowance", false, "Only the founder can do this."],
    ] as const) {
      expect(box(name), name).toBeDisabled();
      expect((box(name) as HTMLInputElement).checked, name).toBe(ticked);
      expect(document.getElementById(box(name).getAttribute("aria-describedby")!)!, name).toHaveTextContent(why);
    }
  });
});

describe("the HR account", () => {
  it("signs in with its demo password; a browser with an older saved list gets it only after a demo reset", () => {
    expect(checkCredentials("devika@enzi.example", "hr-demo")).toMatchObject({ ok: true, user: { id: "usr-devika", role: "hr" } });
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().filter((u) => u.role !== "hr")));
    expect(readUsers()).toHaveLength(9);
    expect(checkCredentials("devika@enzi.example", "hr-demo").ok).toBe(false);
    resetAll();
    expect(checkCredentials("devika@enzi.example", "hr-demo").ok).toBe(true);
  });

  it("holds no right in an area it does not see", () => {
    for (const a of AREAS.filter((x) => !canSee({ role: "hr" }, x.id))) {
      expect(ACTIONS.filter((x) => x.area === a.id && can({ role: "hr" }, x.key)), a.id).toEqual([]);
    }
  });
});
