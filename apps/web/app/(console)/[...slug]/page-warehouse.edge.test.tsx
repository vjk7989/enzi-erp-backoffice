// S4.1.1 edges: the Warehouse placeholders in the catch-all page and its static params (plan S4.1.1 AC 2, ADR-029, ADR-035 d1).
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
  ["My tasks", "/warehouse/tasks"],
  ["Arrivals", "/warehouse/arrivals"],
  ["Put away", "/warehouse/putaway"],
  ["Transfer picks", "/warehouse/transfer-batches"],
  ["Online picks", "/warehouse/order-picks"],
  ["Manifests", "/warehouse/manifests"],
  ["Labels", "/warehouse/labels"],
  ["Reports", "/warehouse/reports"],
];
const ALL = ["/warehouse", ...CHILDREN.map(([, h]) => h)];
// Derived, so the suite keeps passing as real Warehouse routes land.
const pending = () => ALL.filter((h) => !existsSync(routeFile(h)));

afterEach(() => vi.mocked(notFound).mockClear());

describe("static params include the Warehouse placeholders exactly once", () => {
  it("every Warehouse path without a page.tsx is listed once; a built one is not listed", () => {
    for (const h of ALL) expect(paths().filter((p) => p === h), h).toHaveLength(pending().includes(h) ? 1 : 0);
  });

  it("nothing else under /warehouse is listed (no record view or edit sub-routes)", () => {
    expect(paths().filter((p) => p === "/warehouse" || p.startsWith("/warehouse/")).sort()).toEqual([...pending()].sort());
    for (const p of ["/warehouse/arrivals/view", "/warehouse/manifests/edit", "/warehouse/transfer-batches/view"]) expect(paths()).not.toContain(p);
  });

  it("the whole list still has no duplicates (Overview shares /warehouse)", () => {
    expect(new Set(paths()).size).toBe(paths().length);
  });

  it("the nav and the test agree on the Warehouse paths", () => {
    const w = nav.find((i) => i.area === "warehouse")!;
    expect([w.href, ...w.children!.map((c) => c.href)].filter((h, i, a) => a.indexOf(h) === i)).toEqual(ALL);
  });

  it("a Warehouse path is listed as path segments, not one joined string", () => {
    const p = generateStaticParams().find((x) => x.slug.join("/") === "warehouse/transfer-batches");
    if (pending().includes("/warehouse/transfer-batches")) expect(p?.slug).toEqual(["warehouse", "transfer-batches"]);
  });
});

describe("rendering the Warehouse placeholders", () => {
  it("/warehouse is the module placeholder 'Warehouse comes next', not an Overview screen", async () => {
    if (!pending().includes("/warehouse")) return;
    await renderAt("/warehouse");
    expect(screen.getByRole("heading", { level: 1, name: "Warehouse comes next" })).toBeInTheDocument();
    expect(screen.queryByText("This Warehouse screen is being built.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Overview" })).not.toBeInTheDocument();
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each(CHILDREN)("%s (%s) says 'This Warehouse screen is being built.' with a back link to the overview", async (title, href) => {
    if (!pending().includes(href)) return;
    await renderAt(href);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText("This Warehouse screen is being built.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Warehouse · Overview/ })).toHaveAttribute("href", "/warehouse");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("the Warehouse Reports child is a Warehouse screen, not the company Reports module", async () => {
    if (!pending().includes("/warehouse/reports")) return;
    await renderAt("/warehouse/reports");
    expect(screen.getByText("This Warehouse screen is being built.")).toBeInTheDocument();
    expect(screen.queryByText("Reports comes next")).not.toBeInTheDocument();
  });

  it("Transfer picks is a Warehouse screen, not the Stock Transfers page", async () => {
    if (!pending().includes("/warehouse/transfer-batches")) return;
    await renderAt("/warehouse/transfer-batches");
    expect(screen.getByRole("heading", { level: 1, name: "Transfer picks" })).toBeInTheDocument();
    expect(screen.queryByText(/Stock/)).not.toBeInTheDocument();
  });

  it.each([
    "/warehouse/task",
    "/warehouse/arrivals/view",
    "/warehouse/manifests/edit",
    "/warehouse/put-away",
    "/warehouse/transfers",
    "/warehouse/Arrivals",
    "/warehouses",
    "/warehouse/tasks/extra",
  ])("%s is not a menu path, so it is not found", async (path) => {
    await expect(renderAt(path)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
