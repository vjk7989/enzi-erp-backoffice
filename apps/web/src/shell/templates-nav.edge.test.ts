// SB1.2 edges: the PO templates and price lists nav entries, record links and route folders (static export, ADR-029).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateStaticParams } from "@/app/(console)/[...slug]/page";
import { editHref, recordHref } from "./links";
import { findNav, nav } from "./nav";

const CONSOLE = join(process.cwd(), "app", "(console)");
const buying = () => nav.find((i) => i.label === "Buying")!;
const KINDS = ["templates", "price-lists"] as const;

describe("nav", () => {
  it("PO templates and Price lists sit after Contracts and before Reports, each once", () => {
    const hrefs = buying().children!.map((c) => c.href);
    const i = hrefs.indexOf("/buying/contracts");
    expect(hrefs.slice(i, i + 4)).toEqual(["/buying/contracts", "/buying/templates", "/buying/price-lists", "/buying/reports"]);
    expect(hrefs.filter((h) => h === "/buying/templates")).toHaveLength(1);
    expect(hrefs.filter((h) => h === "/buying/price-lists")).toHaveLength(1);
  });

  it("the labels are PO templates and Price lists, with no area of their own (they follow Buying)", () => {
    const kids = buying().children!;
    expect(kids.find((c) => c.href === "/buying/templates")).toEqual({ label: "PO templates", href: "/buying/templates" });
    expect(kids.find((c) => c.href === "/buying/price-lists")).toEqual({ label: "Price lists", href: "/buying/price-lists" });
  });

  // findNav matches exact hrefs only (it feeds the catch-all page), so only the list paths are asked.
  it.each([
    ["/buying/templates", "PO templates"],
    ["/buying/price-lists", "Price lists"],
  ])("findNav(%s) finds %s under Buying", (path, label) => {
    const m = findNav(path);
    expect(m?.item.label).toBe("Buying");
    expect(m?.child?.label).toBe(label);
  });

  it("/buying/templates is not confused with a longer look-alike path", () => {
    expect(findNav("/buying/templatesx")?.child?.label).not.toBe("PO templates");
  });
});

describe("record links", () => {
  it.each(KINDS)("%s view and edit links go under /buying with the id in the query", (kind) => {
    expect(recordHref(kind, "tpl-1")).toBe(`/buying/${kind}/view?id=tpl-1`);
    expect(editHref(kind, "tpl-1")).toBe(`/buying/${kind}/edit?id=tpl-1`);
  });

  it.each(KINDS)("%s links round-trip an awkward id", (kind) => {
    for (const id of ["a b", "a&b=c", "x#1", "100%", "C:\\t\\1", "बिल ✓"]) {
      const u = new URL(recordHref(kind, id), "http://x");
      expect(u.searchParams.get("id")).toBe(id);
      expect(u.pathname).toBe(`/buying/${kind}/view`);
    }
  });
});

describe("route folders (static export)", () => {
  it.each(KINDS.flatMap((k) => ["", "new", "view", "edit"].map((p) => [k, p] as const)))("%s/%s has a page", (kind, sub) => {
    expect(existsSync(join(CONSOLE, "buying", kind, ...(sub ? [sub] : []), "page.tsx"))).toBe(true);
  });

  it("the catch-all placeholder does not also claim the new pages", () => {
    const listed = generateStaticParams().map((p) => `/${p.slug.join("/")}`);
    expect(listed).not.toContain("/buying/templates");
    expect(listed).not.toContain("/buying/price-lists");
  });
});
