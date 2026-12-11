import { existsSync } from "node:fs";
import { join } from "node:path";

import { nav } from "@/src/shell/nav";

import { generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const paths = () => generateStaticParams().map((p) => `/${p.slug.join("/")}`);
const stock = () => nav.find((i) => i.label === "Stock")!;
// A Stock nav child is pending (a placeholder) while it has no page.tsx of its own; derived, so it keeps passing as routes land.
const routeFile = (href: string) => join(process.cwd(), "app", "(console)", ...href.slice(1).split("/"), "page.tsx");
const pending = () => stock().children!.map((c) => c.href).filter((h) => !existsSync(routeFile(h)));

describe("catch-all static params for the Stock sub-pages", () => {
  it.each(["/stock/adjustments", "/stock/counts"])("%s now has its own route, so it is not a placeholder", (p) => {
    expect(paths()).not.toContain(p);
  });

  it("only Stock nav children without a page.tsx are placeholders", () => {
    const children = stock().children!.map((c) => c.href).filter((h) => h !== stock().href);
    expect(children).toHaveLength(10);
    for (const h of children) expect(paths().includes(h)).toBe(pending().includes(h));
  });

  it("the pending Stock children are only Inspection and Reports (built on other branches)", () => {
    for (const h of pending()) expect(["/stock/inspection", "/stock/reports"]).toContain(h);
  });

  it.each(["/stock/levels", "/stock/replenishment"])("%s has its own route, so it is not a placeholder", (p) => {
    expect(existsSync(routeFile(p))).toBe(true);
    expect(paths()).not.toContain(p);
  });

  it.each(["/stock/transfers", "/stock/moves", "/stock/styles", "/stock/locations"])("%s has its own route, so it is not a placeholder", (p) => {
    expect(paths()).not.toContain(p);
  });

  it("the record and new sub-routes are never placeholders", () => {
    for (const p of ["/stock/transfers/new", "/stock/transfers/view", "/stock/moves/new"]) expect(paths()).not.toContain(p);
  });

  it("lists each path once", () => {
    expect(new Set(paths()).size).toBe(paths().length);
  });

  it("the Stock overview has its own route too, so the only /stock placeholders are the pending children", () => {
    expect(paths()).not.toContain("/stock");
    expect(paths().filter((p) => p.startsWith("/stock/")).sort()).toEqual([...pending()].sort());
  });
});
