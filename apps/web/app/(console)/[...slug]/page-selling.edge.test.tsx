// S3.1.1 edges: the Selling placeholders in the catch-all page and its static params (plan S3.1.1 AC 4, ADR-029).
import { existsSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { notFound } from "next/navigation";

import { nav } from "@/src/shell/nav";

import ComingNextPage, { generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const renderAt = async (path: string) => render(await ComingNextPage({ params: Promise.resolve({ slug: path.slice(1).split("/") }) }));
const paths = () => generateStaticParams().map((p) => `/${p.slug.join("/")}`);
const routeFile = (href: string) => join(process.cwd(), "app", "(console)", ...href.slice(1).split("/"), "page.tsx");

const CHILDREN: [string, string][] = [
  ["Orders", "/selling/orders"],
  ["Shipments", "/selling/shipments"],
  ["Customer returns", "/selling/customer-returns"],
  ["Till", "/selling/till"],
  ["Till sessions", "/selling/till-sessions"],
  ["Customers and members", "/selling/customers"],
  ["Membership rules", "/selling/membership"],
  ["Tax invoices", "/selling/tax-invoices"],
  ["Sales reports", "/selling/reports"],
];
const ALL = ["/selling", ...CHILDREN.map(([, h]) => h)];
// Derived, so the suite keeps passing as real Selling routes land.
const pending = () => ALL.filter((h) => !existsSync(routeFile(h)));

afterEach(() => vi.mocked(notFound).mockClear());

describe("static params include the Selling placeholders exactly once", () => {
  it("every Selling path without a page.tsx is listed once; a built one is not listed", () => {
    for (const h of ALL) expect(paths().filter((p) => p === h), h).toHaveLength(pending().includes(h) ? 1 : 0);
  });

  it("nothing else under /selling is listed (no record, print or edit sub-routes)", () => {
    expect(paths().filter((p) => p === "/selling" || p.startsWith("/selling/")).sort()).toEqual([...pending()].sort());
    for (const p of ["/selling/orders/view", "/selling/tax-invoices/print", "/selling/orders/edit"]) expect(paths()).not.toContain(p);
  });

  it("the whole list still has no duplicates (Overview shares /selling)", () => {
    expect(new Set(paths()).size).toBe(paths().length);
  });

  it("the nav and the test agree on the Selling paths", () => {
    const s = nav.find((i) => i.area === "selling")!;
    expect([s.href, ...s.children!.map((c) => c.href)].filter((h, i, a) => a.indexOf(h) === i)).toEqual(ALL);
  });
});

describe("rendering the Selling placeholders", () => {
  it("/selling is the module placeholder 'Selling comes next', not an Overview screen", async () => {
    if (!pending().includes("/selling")) return;
    await renderAt("/selling");
    expect(screen.getByRole("heading", { level: 1, name: "Selling comes next" })).toBeInTheDocument();
    expect(screen.queryByText("This Selling screen is being built.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Overview" })).not.toBeInTheDocument();
  });

  it.each(CHILDREN)("%s (%s) says 'This Selling screen is being built.' with a back link to the overview", async (title, href) => {
    if (!pending().includes(href)) return;
    await renderAt(href);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText("This Selling screen is being built.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Selling · Overview/ })).toHaveAttribute("href", "/selling");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("the Selling Reports child is a Selling screen, not the company Reports module", async () => {
    if (!pending().includes("/selling/reports")) return;
    await renderAt("/selling/reports");
    expect(screen.getByText("This Selling screen is being built.")).toBeInTheDocument();
    expect(screen.queryByText("Reports comes next")).not.toBeInTheDocument();
  });

  it.each(["/selling/order", "/selling/orders/view", "/selling/tax-invoices/print", "/selling/till/sessions", "/sellings"])(
    "%s is not a menu path, so it is not found",
    async (path) => {
      await expect(renderAt(path)).rejects.toThrow("NEXT_NOT_FOUND");
    },
  );
});
