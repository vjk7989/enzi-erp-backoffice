import { render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { AppProviders } from "@/src/data/providers";
import { editHref, recordHref } from "./links";
import { nav } from "./nav";
import { Sidebar } from "./sidebar";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

const at = (path: string) => {
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<Sidebar />, { wrapper: AppProviders });
};
const current = () => screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
const stock = () => nav.find((i) => i.label === "Stock")!;

describe("Stock nav edges", () => {
  beforeEach(() => localStorage.clear());

  it("Stock has exactly its fourteen children, Overview sharing the Stock href", () => {
    expect(stock().children!.map((c) => c.label)).toEqual([
      "Overview",
      "Styles and sizes",
      "Bundles",
      "Locations",
      "Transfers",
      "Moves within a place",
      "Adjustments",
      "Conversions",
      "Counts",
      "Stock levels",
      "Replenishment",
      "Inspection",
      "Fabric rolls",
      "Reports",
    ]);
    expect(stock().children![0].href).toBe(stock().href);
    expect(stock().href).toBe("/stock");
  });

  it("Stock child hrefs are unique", () => {
    const hrefs = stock().children!.map((c) => c.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it.each([
    ["/stock/levels", "Stock levels"],
    ["/stock/replenishment", "Replenishment"],
    ["/stock/bundles", "Bundles"],
    ["/stock/conversions", "Conversions"],
  ])("at %s the %s child is the one current link", (path, label) => {
    at(path);
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveTextContent(label);
  });

  it("every Stock child is /stock or under /stock/", () => {
    for (const c of stock().children!) expect(c.href === "/stock" || c.href.startsWith("/stock/")).toBe(true);
  });

  it("at /stock the Overview child is the one current link", () => {
    at("/stock");
    const cur = current();
    expect(cur).toHaveLength(1);
    expect(cur[0]).toHaveTextContent("Overview");
    expect(cur[0]).toHaveAttribute("href", "/stock");
  });

  it("Stock children show on a style record page", () => {
    at("/stock/styles/view");
    const li = screen.getByRole("link", { name: "Stock" }).closest("li")!;
    expect(within(li).getByRole("link", { name: "Styles and sizes" })).toHaveAttribute("href", "/stock/styles");
  });

  it.each(["/today", "/stock-take", "/stockx/styles"])("Stock children are hidden at %s", (p) => {
    at(p);
    expect(screen.queryByRole("link", { name: "Styles and sizes" })).toBeNull();
  });
});

describe("style record links", () => {
  it.each(["sty-pace-tee", "sty a/b?c", "sty-ü"])("recordHref and editHref put %j in ?id= under /stock/styles", (id) => {
    const view = new URL(recordHref("styles", id), "http://x");
    const edit = new URL(editHref("styles", id), "http://x");
    expect(view.pathname).toBe("/stock/styles/view");
    expect(edit.pathname).toBe("/stock/styles/edit");
    expect(view.searchParams.get("id")).toBe(id);
    expect(edit.searchParams.get("id")).toBe(id);
  });

  it("Buying kinds still live under /buying", () => {
    expect(recordHref("samples", "s1")).toBe("/buying/samples/view?id=s1");
    expect(editHref("suppliers", "s1")).toBe("/buying/suppliers/edit?id=s1");
  });
});
