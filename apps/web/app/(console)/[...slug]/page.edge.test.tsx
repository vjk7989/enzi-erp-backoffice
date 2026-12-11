import { existsSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { notFound } from "next/navigation";

import { nav } from "../../../src/shell/nav";

import ComingNextPage, { dynamicParams, generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const renderAt = async (slug: string[]) => render(await ComingNextPage({ params: Promise.resolve({ slug }) }));
// vitest runs from apps/web
const consoleDir = join(process.cwd(), "app", "(console)");

describe("catch-all page (orchestrator decision: placeholder for any nav path; real routes win at request time)", () => {
  afterEach(() => vi.mocked(notFound).mockClear());

  const buyingKids = nav.find((i) => i.href === "/buying")!.children!.filter((c) => c.href !== "/buying");

  // Spec update (ADR-029): a static export forbids on-demand params, so every placeholder is listed up front.
  describe("static params (ADR-029)", () => {
    const allNav = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    const hasRouteFolder = (href: string) => existsSync(join(consoleDir, ...href.slice(1).split("/"), "page.tsx"));
    const listed = () => generateStaticParams().map((p) => `/${p.slug.join("/")}`);

    it("dynamicParams is false", () => {
      expect(dynamicParams).toBe(false);
    });

    it.each(nav.filter((i) => !hasRouteFolder(i.href)).map((i) => i.href))("lists the placeholder module %s", (href) => {
      expect(listed()).toContain(href);
    });

    // S2.2.1 built /stock; /warehouse is still a placeholder module.
    it("has at least one placeholder module (warehouse is not built yet)", () => {
      expect(hasRouteFolder("/warehouse")).toBe(false);
      expect(listed()).toContain("/warehouse");
    });

    it("leaves out /stock now that it has its own route (S2.2.1)", () => {
      expect(hasRouteFolder("/stock")).toBe(true);
      expect(listed()).not.toContain("/stock");
    });

    it.each(["/today", "/needs-attention", "/buying", "/settings"])("leaves out %s, which has its own route", (href) => {
      expect(hasRouteFolder(href)).toBe(true);
      expect(listed()).not.toContain(href);
    });

    it.each(allNav.filter((h) => h.startsWith("/buying/") && hasRouteFolder(h)))("leaves out the built Buying child %s", (href) => {
      expect(listed()).not.toContain(href);
    });

    it("lists exactly the nav paths without a route folder, each once", () => {
      const paths = listed();
      expect(new Set(paths).size).toBe(paths.length);
      expect([...paths].sort()).toEqual([...new Set(allNav.filter((h) => !hasRouteFolder(h)))].sort());
    });

    it("gives each slug as non-empty path segments with no slashes inside", () => {
      for (const { slug } of generateStaticParams()) {
        expect(slug.length).toBeGreaterThan(0);
        for (const s of slug) expect(s).toMatch(/^[^/\\]+$/);
      }
    });
  });

  it.each(buyingKids.map((c) => [c.href, c.label]))("renders the being-built placeholder for the Buying sub-page %s", async (href, label) => {
    await renderAt(href.slice(1).split("/"));
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(label);
    expect(screen.getByText("This Buying screen is being built.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buying · Overview" })).toHaveAttribute("href", "/buying");
  });

  it("does not serve /settings", async () => {
    await expect(renderAt(["settings"])).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("still serves /buying as the Overview, with no back link to itself", async () => {
    await renderAt(["buying"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Overview");
    expect(screen.queryByRole("link", { name: "Buying · Overview" })).toBeNull();
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each(nav.filter((i) => i.href !== "/settings" && i.href !== "/buying").map((i) => i.href))(
    "still serves the module placeholder %s",
    async (href) => {
      await renderAt(href.slice(1).split("/"));
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      expect(notFound).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an unknown slug", ["nope"]],
    ["an unknown Buying child", ["buying", "nope"]],
    ["a record under a Buying child", ["buying", "requisitions", "req-001"]],
    ["a deeper path under a module", ["stock", "anything"]],
    ["a wrong-case slug", ["Buying"]],
    ["a Windows-style separator", ["buying\\quotes"]],
    ["an empty segment", [""]],
    ["settings with a child", ["settings", "users"]],
  ])("gives notFound for %s", async (_name, slug) => {
    await expect(renderAt(slug)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("generateStaticParams lists each top-level placeholder once, without /settings or Buying sub-pages", () => {
    const paths = generateStaticParams().map((p) => `/${p.slug.join("/")}`);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).not.toContain("/settings");
    expect(paths.filter((p) => p.startsWith("/buying/"))).toEqual([]);
  });

  // AC S1.3.2: every nav link resolves — by its own route folder, or by the catch-all placeholder.
  it.each(nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]))("nav link %s still resolves", async (href) => {
    const ownRoute = existsSync(join(consoleDir, ...href.slice(1).split("/"), "page.tsx"));
    if (ownRoute) return;
    await renderAt(href.slice(1).split("/"));
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});
