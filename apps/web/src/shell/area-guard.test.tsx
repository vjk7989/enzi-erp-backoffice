import { render, screen } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { AreaGuard } from "./area-guard";
import { areaForPath } from "./nav";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));

const open = (userId: string, path: string) => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, userId);
  vi.mocked(usePathname).mockReturnValue(path);
  return render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: AppProviders },
  );
};

describe("areaForPath", () => {
  it("maps items, nested paths and trailing slashes to their area", () => {
    expect(areaForPath("/money")).toEqual({ area: "money", label: "Money" });
    expect(areaForPath("/buying/suppliers/view")).toEqual({ area: "buying", label: "Buying" });
    expect(areaForPath("/buying/suppliers/")).toEqual({ area: "buying", label: "Buying" });
    expect(areaForPath("/needs-attention")).toEqual({ area: "attention", label: "Needs attention" });
    expect(areaForPath("/settings/users")).toEqual({ area: "settings", label: "Settings" });
  });
  it("buying reports belong to Reports; other buying pages do not", () => {
    expect(areaForPath("/buying/reports")).toEqual({ area: "reports", label: "Reports" });
    expect(areaForPath("/buying/reports/")).toEqual({ area: "reports", label: "Reports" });
    expect(areaForPath("/buying/purchase-orders")?.area).toBe("buying");
  });
  it("does not match a longer name that merely starts the same, or an unknown path", () => {
    expect(areaForPath("/moneyx")).toBeUndefined();
    expect(areaForPath("/sign-in")).toBeUndefined();
    expect(areaForPath("/")).toBeUndefined();
  });
});

describe("AreaGuard", () => {
  it.each([
    ["usr-kabir", "/money", "Money"],
    ["usr-kabir", "/selling", "Selling"],
    ["usr-kabir", "/buying/reports", "Reports"],
    ["usr-rajesh", "/making", "Making"],
    ["usr-rajesh", "/reports", "Reports"],
    ["usr-kabir", "/selling", "Selling"],
    ["usr-anil", "/making", "Making"],
    ["usr-farah", "/warehouse", "Warehouse"],
    ["usr-meera", "/money", "Money"],
  ])("%s opening %s sees the access page for %s, with a link to Today", (id, path, label) => {
    open(id, path);
    expect(screen.getByText(`You don't have access to ${label}.`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it.each([
    ["usr-sujith", "/selling"],
    ["usr-sujith", "/buying/reports"],
    ["usr-anil", "/buying/reports"],
    ["usr-anil", "/money"],
    ["usr-kabir", "/buying/suppliers"],
    ["usr-kabir", "/today"],
    ["usr-rajesh", "/warehouse"],
    ["usr-aditi", "/buying/reports/"],
  ])("%s opening %s sees the page", (id, path) => {
    open(id, path);
    expect(screen.getByText("the page")).toBeInTheDocument();
  });

  it("lets paths outside the menu through", () => {
    open("usr-kabir", "/some/unknown");
    expect(screen.getByText("the page")).toBeInTheDocument();
  });
});
