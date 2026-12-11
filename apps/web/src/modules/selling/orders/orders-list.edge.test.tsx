// S3.2.3 edge (baseline updated S3.3.4: 24 + 16 shipped orders = 40, 25 rows a page): the orders list - chips, ?customer=, search, access and the empty state (plan S3.2.3, ADR-032 + addenda, ADR-034 d1-2).
import { AREAS } from "@enzi/domain/access";
import { orderStatus, OrderSchema } from "@enzi/domain/sales/order";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/selling/orders.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";
import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { AreaGuard } from "@/src/shell/area-guard";
import { OrderList } from "./orders-list";

const nav = vi.hoisted(() => ({ search: "", path: "/selling/orders" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const SEED_COPY = structuredClone(seed);
const stamp = { createdAt: "t", updatedAt: "t" };
const statusOf = (i: number) => orderStatus(OrderSchema.parse({ ...seed[i], ...stamp }));
const idx = (pred: (s: string) => boolean) => seed.map((_, i) => i).filter((i) => pred(statusOf(i)));
const CANCELLED = idx((s) => s === "cancelled");
const WAITING = idx((s) => s === "waiting");
/** S3.3.4: the list holds both order seeds; status is derived with each order's shipments. */
const ORDERS = [...seed, ...shippedSeed];
const statusWith = (o: (typeof ORDERS)[number]) => orderStatus(OrderSchema.parse({ ...o, ...stamp }), shipmentSeed.filter((s) => s.orderId === o.id));
const PAGE = 25;

const rowLinks = () => screen.queryAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/selling/orders/view?id="));
const shown = () => rowLinks().map((a) => a.textContent);
const chip = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const loaded = () => screen.findByRole("link", { name: seed[23].number });
const search = (v: string) => fireEvent.change(screen.getByLabelText("Search the table"), { target: { value: v } });

beforeEach(() => {
  localStorage.clear();
  nav.search = "";
  nav.path = "/selling/orders";
});

describe("chips", () => {
  it("each chip shows the right count: Open 33 · Not yet shipped 21 · Waiting 4 · Partly shipped 3 · Failed 4 · Delivered 4 · Cancelled 3 · All 40", async () => {
    renderAs(<OrderList />);
    await loaded();
    expect(screen.getByText("33 of 40 orders")).toBeInTheDocument();
    expect(rowLinks()).toHaveLength(PAGE);
    for (const [name, n] of [
      ["Not yet shipped", 21],
      ["Waiting for stock", 4],
      ["Partly shipped", 3],
      ["Failed delivery", 4],
      ["Delivered", 4],
      ["Cancelled", 3],
      ["All", 40],
      ["Open", 33],
    ] as const) {
      chip(name);
      await waitFor(() => expect(screen.getByText(`${n} of 40 orders`)).toBeInTheDocument());
      expect(rowLinks(), name).toHaveLength(Math.min(n, PAGE));
    }
  });

  it("Open is the default and excludes every cancelled order", async () => {
    renderAs(<OrderList />);
    await loaded();
    expect(screen.getByRole("radio", { name: "Open" })).toHaveAttribute("aria-checked", "true");
    for (const i of CANCELLED) expect(shown()).not.toContain(seed[i].number);
  });

  it("Waiting for stock shows exactly the waiting orders; Cancelled exactly the cancelled ones", async () => {
    renderAs(<OrderList />);
    await loaded();
    chip("Waiting for stock");
    await waitFor(() => expect(shown().sort()).toEqual(WAITING.map((i) => seed[i].number).sort()));
    chip("Cancelled");
    await waitFor(() => expect(shown().sort()).toEqual(CANCELLED.map((i) => seed[i].number).sort()));
  });

  it("rows are newest number first and link to the order view by id", async () => {
    renderAs(<OrderList />);
    await loaded();
    chip("All");
    await waitFor(() => expect(rowLinks()).toHaveLength(PAGE));
    expect(shown()).toEqual(ORDERS.map((o) => o.number).sort().reverse().slice(0, PAGE));
    for (const a of rowLinks()) {
      const o = ORDERS.find((s) => s.number === a.textContent)!;
      expect(a).toHaveAttribute("href", `/selling/orders/view?id=${o.id}`);
    }
  });
});

describe("columns", () => {
  it("a waiting order shows customer name + phone, city/state, items, value in rupees and the status pill", async () => {
    const o = seed[12]; // ENZ-100242, Shift Hoodie Ember XXL 3 x 3,999, waiting
    nav.search = `customer=${o.customerId}`;
    renderAs(<OrderList />);
    await screen.findByRole("link", { name: o.number });
    const row = screen.getByRole("link", { name: o.number }).closest("tr")!;
    expect(row).toHaveTextContent(o.shipTo.name);
    expect(row).toHaveTextContent(o.shipTo.phone);
    expect(row).toHaveTextContent(`${o.shipTo.city}, ${o.shipTo.stateCode}`);
    expect(row).toHaveTextContent(/11,997/);
    expect(row).toHaveTextContent("Waiting for stock");
  });

  it("a cancelled order shows 0 items and a 0 value, and the Cancelled pill", async () => {
    const i = CANCELLED[0];
    nav.search = `customer=${seed[i].customerId}`;
    renderAs(<OrderList />);
    await screen.findByText(/of \d+ orders/);
    chip("Cancelled");
    const link = await screen.findByRole("link", { name: seed[i].number });
    const cells = [...link.closest("tr")!.querySelectorAll("td")].map((td) => td.textContent?.trim());
    expect(cells[4]).toBe("0");
    expect(cells[5]).toMatch(/^₹\s?0(\.00)?$/);
    expect(cells[6]).toBe("Cancelled");
  });
});

describe("?customer=", () => {
  it("an unknown customer shows the empty state and 0 of 0", async () => {
    nav.search = "customer=cus-999";
    renderAs(<OrderList />);
    expect(await screen.findByText("No order matches this filter.")).toBeInTheDocument();
    expect(screen.getByText("0 of 0 orders")).toBeInTheDocument();
    expect(rowLinks()).toHaveLength(0);
  });

  it("an empty ?customer= applies no filter", async () => {
    nav.search = "customer=";
    renderAs(<OrderList />);
    await loaded();
    expect(screen.getByText("33 of 40 orders")).toBeInTheDocument();
  });

  it("matches the id exactly, not a prefix (cus-00 finds nothing)", async () => {
    nav.search = "customer=cus-00";
    renderAs(<OrderList />);
    expect(await screen.findByText("0 of 0 orders")).toBeInTheDocument();
  });

  it("the customer filter holds when switching chips (cus-003 has 3 orders, one cancelled)", async () => {
    nav.search = "customer=cus-003";
    renderAs(<OrderList />);
    await screen.findByRole("link", { name: seed[0].number });
    const mine = ORDERS.filter((o) => o.customerId === "cus-003");
    const live = mine.filter((o) => !["cancelled", "delivered"].includes(statusWith(o))).length;
    expect(screen.getByText(`${live} of ${mine.length} orders`)).toBeInTheDocument();
    chip("All");
    await waitFor(() => expect(shown().sort()).toEqual(mine.map((o) => o.number).sort()));
  });
});

describe("search", () => {
  const ready = async () => {
    renderAs(<OrderList />);
    await loaded();
    chip("All");
    await waitFor(() => expect(rowLinks()).toHaveLength(PAGE));
  };

  it("a partial number finds every order that contains it", async () => {
    await ready();
    search("ENZ-10024");
    await waitFor(() => expect(shown().sort()).toEqual(ORDERS.filter((o) => o.number.includes("ENZ-10024")).map((o) => o.number).sort()));
  });

  it("a lowercase 'enz-100253' still finds the order (case-insensitive)", async () => {
    await ready();
    search("enz-100253");
    await waitFor(() => expect(shown()).toEqual(["ENZ-100253"]));
  });

  it("a full phone finds that customer's orders only", async () => {
    await ready();
    const phone = seed[0].shipTo.phone;
    search(phone);
    await waitFor(() => expect(shown().sort()).toEqual(ORDERS.filter((o) => o.shipTo.phone === phone).map((o) => o.number).sort()));
  });

  it("the 10-digit phone without +91 still finds the customer", async () => {
    await ready();
    search("9800010031");
    await waitFor(() => expect(shown().sort()).toEqual(ORDERS.filter((o) => o.customerId === "cus-031").map((o) => o.number).sort()));
  });

  it("records: a phone typed with spaces ('+91 98000 10003') finds nothing (search is a plain substring)", async () => {
    await ready();
    search("+91 98000 10003");
    expect(await screen.findByText("No order matches this filter.")).toBeInTheDocument();
    expect(rowLinks()).toHaveLength(0);
  });

  it("a search with no match shows the empty state", async () => {
    await ready();
    search("ENZ-999999");
    expect(await screen.findByText("No order matches this filter.")).toBeInTheDocument();
  });
});

describe("access to /selling/orders", () => {
  const sellingRoles = AREAS.find((a) => a.id === "selling")!.roles as readonly string[];
  const guard = (userId: string) => {
    nav.path = "/selling/orders";
    localStorage.setItem(SESSION_KEY, userId);
    return render(
      <AreaGuard>
        <p>the page</p>
      </AreaGuard>,
      { wrapper: AppProviders },
    );
  };

  it.each(users.filter((u) => sellingRoles.includes(u.role)).map((u) => [u.role, u.id]))("%s (%s) sees the orders page", (_role, id) => {
    guard(id);
    expect(screen.getByText("the page")).toBeInTheDocument();
  });

  it.each([
    ["designer", "usr-kabir"],
    ["qc", "usr-meera"],
  ])("%s (%s) is denied", (_role, id) => {
    guard(id);
    expect(screen.getByText("You don't have access to Selling.")).toBeInTheDocument();
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });

  it("the roles with Selling include support, store, warehouse, finance, auditor and founder", () => {
    expect([...sellingRoles].sort()).toEqual(["auditor", "finance", "founder", "store", "support", "warehouse"]);
  });

  it.each(users.filter((u) => sellingRoles.includes(u.role)).map((u) => [u.role, u.id]))("%s (%s) gets the list rendered", async (_role, id) => {
    renderAs(<OrderList />, id);
    expect(await screen.findByText("33 of 40 orders")).toBeInTheDocument();
  });
});

describe("empty repo and inputs", () => {
  it("an empty orders repository shows the empty state and 0 of 0", async () => {
    localStorage.setItem("enzi:v1:sales-orders", "[]");
    renderAs(<OrderList />);
    expect(await screen.findByText("No order matches this filter.")).toBeInTheDocument();
    expect(screen.getByText("0 of 0 orders")).toBeInTheDocument();
  });

  it("rendering, filtering and searching never change the seed JSON", async () => {
    renderAs(<OrderList />);
    await loaded();
    chip("All");
    search("enz");
    chip("Cancelled");
    await waitFor(() => expect(rowLinks().length).toBeGreaterThan(0));
    expect(seed).toEqual(SEED_COPY);
  });
});
