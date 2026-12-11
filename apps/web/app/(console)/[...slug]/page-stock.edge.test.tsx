import { nav } from "@/src/shell/nav";

import { generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const paths = () => generateStaticParams().map((p) => `/${p.slug.join("/")}`);

describe("catch-all static params for the Stock sub-pages", () => {
  it.each(["/stock/adjustments", "/stock/counts"])("%s now has its own route, so it is not a placeholder", (p) => {
    expect(paths()).not.toContain(p);
  });

  it("no Stock nav child is a placeholder any more", () => {
    const stock = nav.find((i) => i.label === "Stock")!;
    const children = stock.children!.map((c) => c.href).filter((h) => h !== stock.href);
    expect(children).toHaveLength(6);
    for (const h of children) expect(paths()).not.toContain(h);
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

  it("the Stock overview has its own route too, so no /stock path is a placeholder", () => {
    expect(paths().filter((p) => p === "/stock" || p.startsWith("/stock/"))).toEqual([]);
  });
});
