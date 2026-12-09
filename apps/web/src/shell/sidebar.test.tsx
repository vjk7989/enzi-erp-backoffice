import { render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { Sidebar } from "./sidebar";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

const at = (path: string) => {
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />);
};

const current = () =>
  screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");

describe("Sidebar", () => {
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

  it("shows a user card with initials, name and role", () => {
    at("/today");
    expect(screen.getByText("AR")).toBeInTheDocument();
    expect(screen.getByText("Aditi Rao")).toBeInTheDocument();
    expect(screen.getByText("Buying and sourcing")).toBeInTheDocument();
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
      "Settings",
    ]);
  });

  it("Settings link is present and points to /settings", () => {
    at("/today");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  });

  it("renders the count badge on Today", () => {
    at("/stock");
    const today = screen.getByRole("link", { name: /Today/ });
    expect(within(today).getByText("4")).toBeInTheDocument();
  });

  it("only Today has a count badge", () => {
    at("/stock");
    const withBadge = screen.getAllByRole("link").filter((a) => /\d/.test(a.textContent ?? ""));
    expect(withBadge.map((a) => a.getAttribute("href"))).toEqual(["/today"]);
  });

  it.each(["/today", "/needs-attention", "/stock", "/selling", "/settings"])(
    "marks exactly one link aria-current=page at %s",
    (p) => {
      at(p);
      const cur = current();
      expect(cur).toHaveLength(1);
      expect(cur[0]).toHaveAttribute("href", p);
    },
  );

  it("marks the item for a child path under it (/stock/123)", () => {
    at("/stock/123");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveAttribute("href", "/stock");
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
    at("/stock");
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

  it("renders all 10 Buying child links inside /buying", () => {
    at("/buying");
    const buyingLi = screen.getByRole("link", { name: "Buying" }).closest("li")!;
    expect(within(buyingLi).getAllByRole("link")).toHaveLength(11);
  });

  it("icons are hidden from assistive tech", () => {
    const { container } = at("/today");
    for (const svg of container.querySelectorAll("svg")) {
      expect(svg).toHaveAttribute("aria-hidden");
    }
  });
});
