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

  it.each(["stock", "warehouse", "making", "selling", "money", "reports", "settings", "today", "needs-attention"])(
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

  it("Buying sub-page shows its title, the being-built subtitle and a back link", async () => {
    await renderAt(["buying", "quotes"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Quotes");
    expect(screen.getByText("This Buying screen is being built.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buying · Overview" })).toHaveAttribute("href", "/buying");
  });

  it("every Buying sub-page has a back link to /buying", async () => {
    const kids = nav.find((i) => i.href === "/buying")!.children!.filter((c) => c.href !== "/buying");
    for (const c of kids) {
      const { unmount } = await renderAt(c.href.slice(1).split("/"));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(c.label);
      expect(screen.getByRole("link")).toHaveAttribute("href", "/buying");
      unmount();
    }
  });

  it("/buying (Overview) shows the being-built subtitle and no back link to itself", async () => {
    await renderAt(["buying"]);
    expect(screen.getByText("This Buying screen is being built.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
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

  it("dynamicParams is false (only nav paths are served)", () => {
    expect(dynamicParams).toBe(false);
  });

  it("generateStaticParams covers every nav href and each resolves", () => {
    const params = generateStaticParams();
    const paths = params.map((p) => `/${p.slug.join("/")}`);
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    expect(new Set(paths)).toEqual(new Set(all));
    for (const p of paths) expect(findNav(p)).toBeDefined();
    for (const p of params) expect(p.slug.every((s) => s.length > 0)).toBe(true);
  });
});
