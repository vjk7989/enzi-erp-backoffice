import { findNav, groupLabels, nav, type NavGroup } from "./nav";

const labelsIn = (g: NavGroup) => nav.filter((i) => i.group === g).map((i) => i.label);
const buying = () => nav.find((i) => i.label === "Buying")!;

describe("nav config", () => {
  it("groups items: top, Operations, Selling, Company, Settings", () => {
    expect(labelsIn("top")).toEqual(["Today", "Needs attention"]);
    expect(labelsIn("operations")).toEqual(["Buying", "Stock", "Warehouse", "Making"]);
    expect(labelsIn("selling")).toEqual(["Selling"]);
    expect(labelsIn("company")).toEqual(["Money", "Reports", "Staff"]);
    expect(labelsIn("settings")).toEqual(["Settings"]);
  });

  it("Settings is the last item", () => {
    expect(nav.at(-1)?.label).toBe("Settings");
  });

  it("group labels: top and settings unlabelled, others named", () => {
    expect(groupLabels).toEqual({
      top: null,
      operations: "Operations",
      selling: "Selling",
      company: "Company",
      settings: null,
    });
  });

  it("Buying has exactly 17 sub-pages under /buying/, Suggested buys right after Requisitions, Budgets right after Purchase orders, Jobber bills right after Supplier invoices", () => {
    const sub = buying().children!.filter((c) => c.href.startsWith("/buying/"));
    expect(sub).toHaveLength(17);
    expect(sub.map((c) => c.href)).toEqual([
      "/buying/requisitions",
      "/buying/suggested-buys",
      "/buying/quotes",
      "/buying/samples",
      "/buying/purchase-orders",
      "/buying/budgets",
      "/buying/shipments",
      "/buying/receipts",
      "/buying/invoices",
      "/buying/jobber-bills",
      "/buying/returns",
      "/buying/suppliers",
      "/buying/materials",
      "/buying/contracts",
      "/buying/templates",
      "/buying/price-lists",
      "/buying/reports",
    ]);
  });

  it("Stock has Overview, Styles and sizes, Bundles, Locations, Transfers, Moves, Adjustments, Conversions, Counts, Stock levels, Replenishment, Inspection, Fabric rolls and Reports", () => {
    const stock = nav.find((i) => i.label === "Stock")!;
    expect(stock.children).toEqual([
      { label: "Overview", href: "/stock" },
      { label: "Styles and sizes", href: "/stock/styles" },
      { label: "Bundles", href: "/stock/bundles" },
      { label: "Locations", href: "/stock/locations" },
      { label: "Transfers", href: "/stock/transfers" },
      { label: "Moves within a place", href: "/stock/moves" },
      { label: "Adjustments", href: "/stock/adjustments" },
      { label: "Conversions", href: "/stock/conversions" },
      { label: "Counts", href: "/stock/counts" },
      { label: "Stock levels", href: "/stock/levels" },
      { label: "Replenishment", href: "/stock/replenishment" },
      { label: "Inspection", href: "/stock/inspection" },
      { label: "Fabric rolls", href: "/stock/rolls" },
      { label: "Reports", href: "/stock/reports" },
    ]);
  });

  it("every Buying child is /buying or under /buying/", () => {
    for (const c of buying().children!) {
      expect(c.href === "/buying" || c.href.startsWith("/buying/")).toBe(true);
    }
  });

  it("Warehouse has ten children in order", () => {
    const wh = nav.find((i) => i.label === "Warehouse")!;
    expect(wh.children!.map((c) => [c.label, c.href])).toEqual([
      ["Overview", "/warehouse"],
      ["My tasks", "/warehouse/tasks"],
      ["Expected arrivals", "/warehouse/expected"],
      ["Arrivals", "/warehouse/arrivals"],
      ["Put away", "/warehouse/putaway"],
      ["Transfer picks", "/warehouse/transfer-batches"],
      ["Online picks", "/warehouse/order-picks"],
      ["Manifests", "/warehouse/manifests"],
      ["Labels", "/warehouse/labels"],
      ["Reports", "/warehouse/reports"],
    ]);
  });

  it("only Buying, Stock, Warehouse, Making, Selling and Money have children", () => {
    expect(nav.filter((i) => i.children).map((i) => i.label)).toEqual(["Buying", "Stock", "Warehouse", "Making", "Selling", "Money"]);
  });

  it("every href starts with '/' and has no trailing slash or whitespace", () => {
    const all = nav.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    for (const h of all) {
      expect(h).toMatch(/^\/[a-z0-9\-/]+$/);
      expect(h.endsWith("/")).toBe(false);
    }
  });

  it("item hrefs are unique and child hrefs are unique", () => {
    const items = nav.map((i) => i.href);
    expect(new Set(items).size).toBe(items.length);
    const kids = nav.flatMap((i) => (i.children ?? []).map((c) => c.href));
    expect(new Set(kids).size).toBe(kids.length);
  });

  it("the only hrefs shared between an item and a child are the Buying, Stock, Warehouse, Making, Selling and Money Overview aliases", () => {
    const items = new Set(nav.map((i) => i.href));
    const shared = nav.flatMap((i) => (i.children ?? []).filter((c) => items.has(c.href)));
    expect(shared).toEqual([
      { label: "Overview", href: "/buying" },
      { label: "Overview", href: "/stock" },
      { label: "Overview", href: "/warehouse" },
      { label: "Production", href: "/making" },
      { label: "Overview", href: "/selling" },
      { label: "Overview", href: "/money" },
    ]);
  });

  it("labels are unique and non-empty, every item has an icon", () => {
    const labels = nav.map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const i of nav) {
      expect(i.label.trim()).not.toBe("");
      expect(i.icon).toBeTruthy();
    }
  });

  it("carries no static count; the sidebar computes the Today badge", () => {
    expect(nav.some((i) => "count" in i)).toBe(false);
  });
});

describe("findNav", () => {
  it("resolves every top-level item without a child (except Buying)", () => {
    for (const i of nav.filter((n) => !n.children)) {
      expect(findNav(i.href)).toEqual({ item: i });
    }
  });

  it("resolves /buying to the Buying item", () => {
    expect(findNav("/buying")?.item.label).toBe("Buying");
  });

  it("resolves nested Buying paths to item + child", () => {
    const m = findNav("/buying/purchase-orders");
    expect(m?.item.label).toBe("Buying");
    expect(m?.child).toEqual({ label: "Purchase orders", href: "/buying/purchase-orders" });
  });

  it("resolves every child href", () => {
    for (const c of buying().children!.filter((x) => x.href !== "/buying")) {
      expect(findNav(c.href)?.child).toBe(c);
    }
  });

  it.each([
    "",
    "/",
    "/unknown",
    "/buying/unknown",
    "/buying/quotes/123",
    "/stock/",
    "/Stock",
    "/STOCK",
    "stock",
    "//stock",
    "/stock?x=1",
    "\\stock",
    "/buying\\quotes",
    " /stock",
  ])("returns undefined for unknown path %j", (p) => {
    expect(findNav(p)).toBeUndefined();
  });
});
