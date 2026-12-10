// SB2.2 edges: the PO print route (ADR-029 static export, ?id=), the area guard, the shell's print classes, printHref and the detail Print link.
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { configure, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { usePathname } from "next/navigation";

import { generateStaticParams } from "@/app/(console)/[...slug]/page";
import PrintPage from "@/app/(console)/buying/purchase-orders/print/page";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { PurchaseOrderDetail } from "@/src/modules/buying/purchase-orders/po-detail";

import { AreaGuard } from "./area-guard";
import { ConsoleShell } from "./console-shell";
import { compareHref, editHref, printHref, recordHref } from "./links";
import { areaForPath, findNav } from "./nav";

const state = vi.hoisted(() => ({ query: "" }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/buying/purchase-orders/print"),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(state.query),
  notFound: vi.fn(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const PRINT = "/buying/purchase-orders/print";
const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const buyingLabel = AREAS.find((a) => a.id === "buying")!.label;

beforeEach(() => {
  localStorage.clear();
  state.query = "";
  vi.mocked(usePathname).mockReturnValue(PRINT);
});

const asUser = (role: UserRole) => localStorage.setItem(SESSION_KEY, idFor(role));

/* ---------- printHref ---------- */

describe("printHref", () => {
  it("builds the static print path with the id in the query", () => {
    expect(printHref("po-sg-000009")).toBe(`${PRINT}?id=po-sg-000009`);
  });

  it.each(["a b", "a&b=c", "x#1", "100%", "a+b", "?id=evil", "C:\\po\\1", "po/../view", "बिल ✓", " lead", "trail "])("round-trips %j", (id) => {
    const url = new URL(printHref(id), "http://x");
    expect(url.pathname).toBe(PRINT);
    expect(url.searchParams.get("id")).toBe(id);
    expect([...url.searchParams.keys()]).toEqual(["id"]);
    expect(url.hash).toBe("");
  });

  it("an empty id gives an empty ?id= (the route then shows No record was chosen)", () => {
    expect(printHref("")).toBe(`${PRINT}?id=`);
  });

  it("is not the view, edit or compare link of the same id", () => {
    const id = "po-in-000212";
    expect(new Set([printHref(id), recordHref("purchase-orders", id), editHref("purchase-orders", id), compareHref(id)]).size).toBe(4);
  });

  it("has no base path (next/link adds it)", () => {
    expect(printHref("x")).not.toContain("enzi-erp-backoffice");
    expect(printHref("x").startsWith("/buying/")).toBe(true);
  });
});

/* ---------- static export ---------- */

describe("static export: the print route has its own folder and the catch-all does not claim it", () => {
  it("app/(console)/buying/purchase-orders/print/page.tsx exists", () => {
    expect(existsSync(join(process.cwd(), "app", "(console)", "buying", "purchase-orders", "print", "page.tsx"))).toBe(true);
  });

  it("the catch-all lists no print path and no purchase-orders sub-path", () => {
    const slugs = generateStaticParams().map((p) => p.slug.join("/"));
    expect(slugs).not.toContain("buying/purchase-orders/print");
    expect(slugs.filter((s) => s.startsWith("buying/purchase-orders/"))).toEqual([]);
  });

  it("the print path is not a nav entry (so the catch-all would never render a placeholder for it)", () => {
    expect(findNav(PRINT)).toBeUndefined();
  });

  it("the route is a client page that reads ?id= through RecordRoute, not a dynamic [id] segment", () => {
    const src = readFileSync(join(process.cwd(), "app", "(console)", "buying", "purchase-orders", "print", "page.tsx"), "utf8");
    expect(src).toMatch(/^"use client";/);
    expect(src).toContain("RecordRoute");
    expect(existsSync(join(process.cwd(), "app", "(console)", "buying", "purchase-orders", "print", "[id]"))).toBe(false);
  });
});

/* ---------- route ---------- */

describe("print route page", () => {
  const page = () => render(<PrintPage />, { wrapper: AppProviders });

  it.each([
    ["no query", ""],
    ["an empty id", "id="],
    ["a whitespace id", "id=%20%20"],
  ])("%s → No record was chosen, with a link back to purchase orders", (_w, q) => {
    asUser("founder");
    state.query = q;
    page();
    expect(screen.getByText("No record was chosen.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to purchase orders/i })).toHaveAttribute("href", "/buying/purchase-orders");
  });

  it("an unknown id → the not-found state", async () => {
    asUser("founder");
    state.query = "id=po-nope";
    page();
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });

  it("a known id → the printable order", async () => {
    asUser("founder");
    state.query = `id=${encodeURIComponent("po-in-000212")}`;
    page();
    expect(await screen.findByRole("heading", { level: 1, name: "Purchase order" })).toBeInTheDocument();
    expect(screen.getByText("PO-IN-000212")).toBeInTheDocument();
  });

  it("an id from printHref reaches the page decoded once", async () => {
    asUser("founder");
    state.query = new URL(printHref("po-in-000212"), "http://x").search.slice(1);
    page();
    expect(await screen.findByText("PO-IN-000212")).toBeInTheDocument();
  });
});

/* ---------- area guard ---------- */

describe("area guard on the print path", () => {
  it.each([PRINT, `${PRINT}/`, `${PRINT}?id=po-in-000212`])("%s maps to Buying", (p) => {
    expect(areaForPath(p)?.area).toBe("buying");
  });

  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id, status: "active" }, "buying")] as const))("%s → allowed=%s", (role, allowed) => {
    asUser(role);
    render(
      <AreaGuard>
        <p>the print page</p>
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    if (allowed) {
      expect(screen.getByText("the print page")).toBeInTheDocument();
    } else {
      expect(screen.getByText(`You don't have access to ${buyingLabel}.`)).toBeInTheDocument();
      expect(screen.queryByText("the print page")).not.toBeInTheDocument();
    }
  });

  it("the store role is one of the refused roles (so the case above refuses someone)", () => {
    expect(canSee({ role: "store", status: "active" }, "buying")).toBe(false);
  });
});

/* ---------- shell print classes ---------- */

describe("console shell when printing", () => {
  const shell = () =>
    render(
      <ConsoleShell>
        <p>printable body</p>
      </ConsoleShell>,
      { wrapper: AppProviders },
    );

  it("the sidebar is print:hidden, and stays hidden in print even with the mobile sheet open", () => {
    asUser("founder");
    const { container } = shell();
    expect(container.querySelector("aside")).toHaveClass("print:hidden");
    screen.getByRole("button", { name: "Open menu" }).click();
    expect(container.querySelector("aside")).toHaveClass("print:hidden");
  });

  it("the topbar sits inside a print:hidden wrapper", () => {
    asUser("founder");
    shell();
    expect(screen.getByRole("button", { name: "Open menu" }).closest(".print\\:hidden")).not.toBeNull();
  });

  it("main and its content are not hidden in print, and lose the screen padding", () => {
    asUser("founder");
    shell();
    const main = screen.getByRole("main");
    expect(main).toHaveTextContent("printable body");
    expect(main.closest(".print\\:hidden")).toBeNull();
    expect(main).toHaveClass("print:p-0");
    expect(main.parentElement).toHaveClass("print:pl-0");
  });

  it("on screen the sidebar and topbar are still there", () => {
    asUser("founder");
    shell();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Find a style/)).toBeInTheDocument();
  });
});

/* ---------- detail Print link ---------- */

describe("PO detail Print link: everyone who can see the PO", () => {
  const BUYING_ROLES = ROLES.filter((r) => canSee({ role: r.id, status: "active" }, "buying")).map((r) => r.id);

  it.each(BUYING_ROLES)("%s sees Print on a partly-received order, linking to printHref", async (role) => {
    asUser(role);
    vi.mocked(usePathname).mockReturnValue("/buying/purchase-orders/view");
    render(<PurchaseOrderDetail id="po-in-000212" />, { wrapper: AppProviders });
    expect(await screen.findByRole("link", { name: "Print" })).toHaveAttribute("href", printHref("po-in-000212"));
  });

  it.each([
    ["draft", "po-in-000219"],
    ["pending-approval", "po-in-000220"],
    ["cancelled", "po-in-000221"],
    ["closed", "po-in-000201"],
  ])("Print is there on a %s order too (auditor, read-only)", async (_s, id) => {
    asUser("auditor");
    render(<PurchaseOrderDetail id={id} />, { wrapper: AppProviders });
    expect(await screen.findByRole("link", { name: "Print" })).toHaveAttribute("href", printHref(id));
  });

  it("an unknown order has no Print link", async () => {
    asUser("founder");
    render(<PurchaseOrderDetail id="po-nope" />, { wrapper: AppProviders });
    await screen.findByText(/can't find/i);
    expect(screen.queryByRole("link", { name: "Print" })).not.toBeInTheDocument();
  });
});
