import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { beforeEach } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { Sidebar } from "./sidebar";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

const at = (path: string) => {
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};

const current = () =>
  screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");

describe("Sidebar", () => {
  // The badge loads after the menu (E37.3): have its code ready.
  beforeAll(() => import("./today-count"));
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.mocked(usePathname).mockReset());

  it("is a Main navigation landmark", () => {
    at("/today");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });

  it("shows brand ENZI and Head office", () => {
    at("/today");
    expect(screen.getByText("ENZI")).toBeInTheDocument();
    expect(screen.getByText("Head office")).toBeInTheDocument();
  });

  it("shows the default user's initials, name and role in the user card", () => {
    at("/today");
    expect(screen.getByText("S")).toBeInTheDocument();
    expect(screen.getByText("Sujith")).toBeInTheDocument();
    expect(screen.getByText("Founder")).toBeInTheDocument();
  });

  it("the account menu offers Switch demo account (to sign-in) and Sign out, which ends the session", async () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    at("/today");
    expect(screen.getByText("Buying and sourcing")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name: /Switch the demo user/ }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Switch demo account" })).toHaveAttribute("href", "/sign-in");
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
  });

  it("an auditor sees Today, Needs attention, Buying, Stock, Warehouse, Making, Selling, Money, Reports and Settings only", () => {
    localStorage.setItem(SESSION_KEY, "usr-anil");
    at("/today");
    const names = screen.getAllByRole("link").map((a) => a.textContent?.replace(/\d+$/, ""));
    expect(names).toEqual(["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Making", "Selling", "Money", "Reports", "Settings"]);
  });

  it("a designer does not see Money or Reports; the group label goes with its last item", () => {
    localStorage.setItem(SESSION_KEY, "usr-kabir");
    at("/today");
    expect(screen.queryByRole("link", { name: "Money" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Reports" })).toBeNull();
    expect(screen.queryByText("Company", { selector: "p" })).toBeNull();
    expect(screen.queryByText("Selling", { selector: "p" })).toBeNull();
  });

  it("shows group labels styled uppercase, no label for top/settings", () => {
    at("/today");
    for (const g of ["Operations", "Selling", "Company"]) {
      const labels = screen.getAllByText(g, { selector: "p" });
      expect(labels).toHaveLength(1);
      expect(labels[0]).toHaveClass("uppercase");
    }
    expect(screen.queryByText("Settings", { selector: "p" })).toBeNull();
  });

  it("renders all top-level links in order with Settings last", () => {
    at("/today");
    const names = screen.getAllByRole("link").map((a) => a.textContent?.replace(/\d+$/, ""));
    expect(names).toEqual([
      "Today",
      "Needs attention",
      "Buying",
      "Stock",
      "Warehouse",
      "Making",
      "Selling",
      "Money",
      "Reports",
      "Staff",
      "Settings",
    ]);
  });

  it("Settings link is present and points to /settings", () => {
    at("/today");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  });

  it("shows what needs the current user on Today (the founder sees every open item), and nowhere else", async () => {
    at("/stock");
    const today = screen.getByRole("link", { name: /Today/ });
    await waitFor(() => expect(within(today).getByText(/^\d+$/)).toBeInTheDocument());
    expect(Number(within(today).getByText(/^\d+$/).textContent)).toBeGreaterThan(0);
    const withBadge = screen.getAllByRole("link").filter((a) => /\d/.test(a.textContent ?? ""));
    expect(withBadge.map((a) => a.getAttribute("href"))).toEqual(["/today"]);
  });

  it("the Today badge follows the user: someone with nothing waiting has none", async () => {
    // Meera (QC) owns the seeded re-inspection; with no inspections she has nothing.
    localStorage.setItem("enzi:v1:inspections", "[]");
    localStorage.setItem("enzi:v1:session", "usr-meera");
    at("/stock");
    await new Promise((r) => setTimeout(r, 300));
    expect(within(screen.getByRole("link", { name: /Today/ })).queryByText(/^\d+$/)).toBeNull();
  });

  it.each(["/today", "/needs-attention", "/making", "/selling", "/settings"])(
    "marks exactly one link aria-current=page at %s",
    (p) => {
      at(p);
      const cur = current();
      expect(cur).toHaveLength(1);
      expect(cur[0]).toHaveAttribute("href", p);
    },
  );

  it("marks the child for a page under Making (/making/tech-packs)", () => {
    at("/making/tech-packs");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/making/tech-packs");
  });

  it("marks the Stock child for its own page (/stock/styles)", () => {
    at("/stock/styles");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/stock/styles");
    expect(screen.getByRole("link", { name: "Styles and sizes" })).toBeInTheDocument();
  });

  it("does not treat a prefix sibling as a child (/stock-take is not /stock)", () => {
    at("/stock-take");
    expect(screen.getByRole("link", { name: "Stock" })).not.toHaveAttribute("aria-current");
  });

  it("unknown path marks nothing current", () => {
    at("/nowhere");
    expect(current()).toHaveLength(0);
  });

  it("Buying children are hidden outside /buying", () => {
    at("/today");
    expect(screen.queryByRole("link", { name: "Quotes" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Overview" })).toBeNull();
  });

  it("Buying children are hidden at /buyingx (prefix, not a child)", () => {
    at("/buyingx");
    expect(screen.queryByRole("link", { name: "Quotes" })).toBeNull();
  });

  it("Buying children show at /buying with Overview current", () => {
    at("/buying");
    expect(screen.getByRole("link", { name: "Quotes" })).toHaveAttribute("href", "/buying/quotes");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveTextContent("Overview");
  });

  it("Buying children show at a Buying sub-page with that child current", () => {
    at("/buying/purchase-orders");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveTextContent("Purchase orders");
    expect(screen.getByRole("link", { name: "Buying" })).not.toHaveAttribute("aria-current");
  });

  it("Buying children show (none current) at a nested unknown Buying path", () => {
    at("/buying/quotes/Q-1");
    expect(screen.getByRole("link", { name: "Quotes" })).toBeInTheDocument();
  });

  it("renders all 18 Buying child links inside /buying", () => {
    at("/buying");
    const buyingLi = screen.getByRole("link", { name: "Buying" }).closest("li")!;
    expect(within(buyingLi).getAllByRole("link")).toHaveLength(19);
  });

  it("icons are hidden from assistive tech", () => {
    const { container } = at("/today");
    for (const svg of container.querySelectorAll("svg")) {
      expect(svg).toHaveAttribute("aria-hidden");
    }
  });
});
