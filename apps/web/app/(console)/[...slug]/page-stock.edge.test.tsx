import { render, screen } from "@testing-library/react";

import ComingNextPage, { generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const paths = () => generateStaticParams().map((p) => `/${p.slug.join("/")}`);

describe("catch-all static params for the Stock sub-pages", () => {
  it.each(["/stock/adjustments", "/stock/counts"])("%s has no route yet, so it is a placeholder path", (p) => {
    expect(paths()).toContain(p);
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

  it.each([
    ["adjustments", "Adjustments"],
    ["counts", "Counts"],
  ])("/stock/%s renders its placeholder titled %s with a way back to Stock", async (slug, title) => {
    render(await ComingNextPage({ params: Promise.resolve({ slug: ["stock", slug] }) }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(screen.getByRole("link", { name: /Stock · Overview/ })).toHaveAttribute("href", "/stock");
  });
});
