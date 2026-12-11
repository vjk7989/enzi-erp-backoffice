import { existsSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { notFound } from "next/navigation";

import { findNav, nav } from "../../../src/shell/nav";

import ComingNextPage, { dynamicParams, generateStaticParams } from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const renderAt = async (slug: string[]) =>
  render(await ComingNextPage({ params: Promise.resolve({ slug }) }));

describe("placeholder catch-all page", () => {
  afterEach(() => vi.mocked(notFound).mockClear());

  it.each(["warehouse", "making", "selling", "money", "reports"])(
    "non-Buying module /%s says '<Module> comes next' and Buying comes first",
    async (s) => {
      await renderAt([s]);
      const item = nav.find((i) => i.href === `/${s}`)!;
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${item.label} comes next`);
      expect(screen.getByText(item.label, { selector: "p" })).toBeInTheDocument();
      expect(screen.getByText(/Buying is being built first/)).toBeInTheDocument();
      expect(screen.queryByRole("link")).toBeNull();
    },
  );

  // Spec change (S1.3.3, round 1): real route folders win at request time, so this page renders the
  // placeholder for any Buying sub-page it is asked for (the unbuilt ones); only /settings is refused.
  it("a Buying sub-page shows its title, the being-built subtitle and a back link", async () => {
    await renderAt(["buying", "quotes"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Quotes");
    expect(screen.getByText("This Buying screen is being built.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buying · Overview" })).toHaveAttribute("href", "/buying");
  });

  it("a Stock sub-page names Stock in the being-built subtitle", async () => {
    await renderAt(["stock", "counts"]);
    expect(screen.getByText("This Stock screen is being built.")).toBeInTheDocument();
  });

  it("does not serve /settings (it has its own route)", async () => {
    await expect(renderAt(["settings"])).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("/buying (Overview) shows the being-built subtitle", async () => {
    await renderAt(["buying"]);
    expect(screen.getByText("This Buying screen is being built.")).toBeInTheDocument();
    expect(screen.queryByText(/comes next/)).toBeNull();
  });

  it.each([
    [["nope"]],
    [["buying", "nope"]],
    [["buying", "quotes", "Q-1"]],
    [["Stock"]],
    [["stock", ""]],
    [[""]],
    [[]],
    [["..", "stock"]],
    [["stock%2F"]],
  ])("unknown slug %j calls notFound", async (slug) => {
    await expect(renderAt(slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("does not call notFound for a known slug", async () => {
    await renderAt(["stock"]);
    expect(notFound).not.toHaveBeenCalled();
  });

  it("dynamicParams is false: every placeholder is listed up front, as a static export needs", () => {
    expect(dynamicParams).toBe(false);
  });

  it("generateStaticParams covers only the modules still without a route, and no Buying sub-page", () => {
    const params = generateStaticParams();
    const paths = params.map((p) => `/${p.slug.join("/")}`);
    const own = ["/settings", "/today", "/needs-attention", "/buying", "/stock", "/selling"];
    // A module href, or a sub-page whose route folder does not exist yet (Stock: Adjustments, Counts), is a placeholder.
    const pending = nav.flatMap((i) => (i.children ?? []).map((c) => c.href)).filter((h) => h !== "/buying" && !h.startsWith("/buying/") && !existsSync(join(process.cwd(), "app", "(console)", ...h.slice(1).split("/"), "page.tsx")));
    expect(new Set(paths)).toEqual(new Set([...nav.map((i) => i.href).filter((h) => !own.includes(h)), ...pending]));
    expect(paths.some((p) => own.includes(p))).toBe(false);
    expect(paths.some((p) => p.startsWith("/buying/"))).toBe(false);
    for (const p of paths) expect(findNav(p)).toBeDefined();
    for (const p of params) expect(p.slug.every((s) => s.length > 0)).toBe(true);
  });
});
