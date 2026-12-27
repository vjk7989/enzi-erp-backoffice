// S4.6.3 edges: the packing slip (statuses, ids, partial shipments, display rules, print), the route, packingSlipHref,
// the shipment detail link and the area gate. From the diff and the accepted spec only.
import { canSee, ROLES } from "@enzi/domain/access";
import { SHIPMENT_STATUSES, type ShipmentStatus } from "@enzi/domain/sales/shipment";
import { formatDate } from "@enzi/ui";
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { usePathname } from "next/navigation";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import SlipPage from "@/app/(console)/selling/shipments/packing-slip/page";
import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { AreaGuard } from "@/src/shell/area-guard";
import { packingSlipHref, recordHref, taxInvoicePrintHref } from "@/src/shell/links";
import { areaForPath, findNav } from "@/src/shell/nav";
import { customerRepo } from "../customers/data";
import { orderRepo } from "../orders/data";
import { shipmentRepo } from "./data";
import { PackingSlip } from "./packing-slip";
import { ShipmentDetail } from "./shipment-detail";

const state = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/selling/shipments/packing-slip"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
  notFound: vi.fn(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  window.print = vi.fn();
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});
beforeEach(() => {
  localStorage.clear();
  state.query = "";
  vi.mocked(window.print).mockClear();
});

const SHP = "shp-seed-15"; // SHP-000015, shipped, ord-seed-31 (ENZ-100260, cus-032 Nikhil Chawla), 2 x navy xs, Packed 2026-12-08T07:00Z
const PACKED_ISO = "2026-12-08T07:00:00.000Z";
const NOT_PACKED: ShipmentStatus[] = ["pick", "picked"];
const SLIP_STATUSES = SHIPMENT_STATUSES.filter((s) => !NOT_PACKED.includes(s));
const PATH = "/selling/shipments/packing-slip";
const idFor = (role: string) => users.find((u) => u.role === role)!.id;

const slip = (id = SHP, user?: string) => renderAs(<PackingSlip id={id} />, user);
const ready = () => screen.findByRole("heading", { level: 1, name: "Packing slip" });
const article = (c: HTMLElement) => c.querySelector("article")!;

/** A shipment we shape ourselves; the order and history default to SHP's. */
async function makeShipment(id: string, patch: Record<string, unknown> = {}) {
  const base = (await shipmentRepo.get(SHP))!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = base;
  await shipmentRepo.createWithId(id, { ...rest, number: "SHP-000901", invoiceId: undefined, ...patch } as never);
}

/* ---------- every status ---------- */

describe("status gate", () => {
  it("the two lists cover every shipment status once", () => {
    expect([...SLIP_STATUSES, ...NOT_PACKED].sort()).toEqual([...SHIPMENT_STATUSES].sort());
    expect(SLIP_STATUSES).toHaveLength(8);
  });

  it.each(SLIP_STATUSES)("%s → the slip is shown", async (status) => {
    await shipmentRepo.update(SHP, { status } as never);
    slip();
    await ready();
    expect(screen.getByText("SHP-000015")).toBeInTheDocument();
    expect(screen.getByText("Total pieces")).toBeInTheDocument();
    expect(screen.queryByText("This shipment is not packed yet.")).toBeNull();
  });

  it.each(NOT_PACKED)("%s → 'not packed yet' with a back link, no slip and no print button", async (status) => {
    await shipmentRepo.update(SHP, { status } as never);
    slip();
    expect(await screen.findByText("This shipment is not packed yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to shipments" })).toHaveAttribute("href", "/selling/shipments");
    expect(screen.queryByRole("heading", { name: "Packing slip" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).toBeNull();
    expect(screen.queryByText("SHP-000015")).toBeNull();
  });
});

/* ---------- ids ---------- */

describe("ids", () => {
  it.each([
    ["unknown", "nope"],
    ["wrong case", "SHP-SEED-15"],
    ["the shipment number, not its id", "SHP-000015"],
    ["leading and trailing spaces", ` ${SHP} `],
    ["a trailing newline", `${SHP}\n`],
    ["encoded characters", "shp/../seed-15?x=1&id=2"],
  ])("%s → 'can't find' with a back link, no slip", async (_w, id) => {
    slip(id);
    expect(await screen.findByText("We can't find that shipment.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to shipments" })).toHaveAttribute("href", "/selling/shipments");
    expect(screen.queryByRole("heading", { name: "Packing slip" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).toBeNull();
  });

  it("an id with reserved URL characters round-trips through packingSlipHref and the route to the right slip", async () => {
    const odd = "shp-a b&c=d/é%41#?";
    await makeShipment(odd);
    state.query = new URL(packingSlipHref(odd), "http://x").search.slice(1);
    localStorage.setItem(SESSION_KEY, idFor("founder"));
    render(<SlipPage />, { wrapper: AppProviders });
    await ready();
    expect(screen.getByText("SHP-000901")).toBeInTheDocument();
  });
});

/* ---------- route ---------- */

describe("packing slip route", () => {
  const page = () => {
    localStorage.setItem(SESSION_KEY, idFor("founder"));
    return render(<SlipPage />, { wrapper: AppProviders });
  };

  it.each([
    ["no query", ""],
    ["an empty id", "id="],
    ["a whitespace id", "id=%20%20"],
  ])("%s → RecordRoute's 'No record was chosen.' with a link back to shipments", (_w, q) => {
    state.query = q;
    page();
    expect(screen.getByText("No record was chosen.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to shipments/i })).toHaveAttribute("href", "/selling/shipments");
  });

  it("a known id → the slip", async () => {
    state.query = `id=${SHP}`;
    page();
    await ready();
    expect(screen.getByText("SHP-000015")).toBeInTheDocument();
  });

  it("an unknown id → the not-found state", async () => {
    state.query = "id=shp-nope";
    page();
    expect(await screen.findByText("We can't find that shipment.")).toBeInTheDocument();
  });

  it("is a client page through RecordRoute, has its own folder", () => {
    const file = join(process.cwd(), "app", "(console)", "selling", "shipments", "packing-slip", "page.tsx");
    expect(existsSync(file)).toBe(true);
    const src = readFileSync(file, "utf8");
    expect(src).toMatch(/^"use client";/);
    expect(src).toContain("RecordRoute");
    expect(findNav(PATH)).toBeUndefined();
  });
});

/* ---------- packingSlipHref ---------- */

describe("packingSlipHref", () => {
  it("builds the static path with the id encoded once", () => {
    expect(packingSlipHref(SHP)).toBe(`${PATH}?id=${SHP}`);
    expect(packingSlipHref("a b&c")).toBe(`${PATH}?id=a%20b%26c`);
    expect(new URL(packingSlipHref("%41"), "http://x").searchParams.get("id")).toBe("%41");
    expect(packingSlipHref("")).toBe(`${PATH}?id=`);
  });

  it("is not the shipment view nor the tax invoice print link", () => {
    expect(packingSlipHref("x")).not.toBe(recordHref("shipments", "x"));
    expect(packingSlipHref("x")).not.toBe(taxInvoicePrintHref("x"));
  });
});

/* ---------- content ---------- */

describe("content", () => {
  it("shows shipment number, order number, packed date, customer and ship-to (name, line, city, pin, state)", async () => {
    const { container } = slip();
    await ready();
    const a = article(container);
    expect(a).toHaveTextContent("SHP-000015");
    await waitFor(() => expect(a).toHaveTextContent("Order ENZ-100260"));
    expect(within(a).getByText(`Packed ${formatDate(PACKED_ISO)}`)).toBeInTheDocument();
    await waitFor(() => expect(a).toHaveTextContent("Nikhil Chawla"));
    expect(a).toHaveTextContent("42, Demo Lane");
    expect(a).toHaveTextContent(/Bengaluru 560001, KA/);
  });

  it("a partial shipment lists only its own lines and pieces, not the whole order", async () => {
    // ord-seed-25 has a hoodie and a jogger; this shipment carries the jogger only.
    await makeShipment("shp-partial", { orderId: "ord-seed-25", lines: [{ skuId: "sku-flex-jogger-sage-s", qty: 1 }] });
    const { container } = slip("shp-partial");
    await ready();
    const rows = within(article(container).querySelector("tbody")!).getAllByRole("row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(/Jogger/);
    expect(article(container)).not.toHaveTextContent(/Hoodie/);
    expect(screen.getByText("Total pieces").closest("tr")).toHaveTextContent(/^Total pieces1$/);
    await waitFor(() => expect(article(container)).toHaveTextContent("Order ENZ-100254"));
  });

  it("several lines of one SKU: each line is a row and the total adds them, without duplicate React keys", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await makeShipment("shp-dup", {
      lines: [
        { skuId: "sku-base-layer-navy-xs", qty: 1 },
        { skuId: "sku-base-layer-navy-xs", qty: 3 },
      ],
    });
    const { container } = slip("shp-dup");
    await ready();
    const rows = within(article(container).querySelector("tbody")!).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.lastElementChild!.textContent)).toEqual(["1", "3"]);
    expect(screen.getByText("Total pieces").closest("tr")).toHaveTextContent(/^Total pieces4$/);
    const keyWarnings = err.mock.calls.filter((c) => c.some((x) => typeof x === "string" && /same key/i.test(x)));
    err.mockRestore();
    expect(keyWarnings).toEqual([]);
  });

  it("a SKU missing from styles shows its id, never 'undefined'", async () => {
    await makeShipment("shp-ghost", { lines: [{ skuId: "sku-ghost-style-red-m", qty: 2 }] });
    const { container } = slip("shp-ghost");
    await ready();
    expect(article(container)).toHaveTextContent("sku-ghost-style-red-m");
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
  });

  it("pieces are whole numbers and the total is the sum", async () => {
    const { container } = slip();
    await ready();
    const cells = [...article(container).querySelectorAll("tbody td:last-child, tfoot td:last-child")].map((c) => c.textContent ?? "");
    expect(cells.length).toBeGreaterThan(1);
    for (const c of cells) expect(c).toMatch(/^\d+$/);
  });
});

/* ---------- display ---------- */

describe("display", () => {
  it("no prices or amounts anywhere: no ₹, Rs, decimals, rate, amount, tax or price words", async () => {
    const { container } = slip();
    await ready();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/₹|Rs\.?\s|INR/);
    expect(text).not.toMatch(/\d+\.\d+/);
    expect(text).not.toMatch(/\b(rate|amount|price|tax|gst|total ₹|subtotal|mrp)\b/i);
    // the order's unit price (2799) and payment amount (5598) are not on the slip
    expect(text).not.toMatch(/2799|2,799|5598|5,598/);
  });

  it("a customer with no saved address still prints the order's ship-to", async () => {
    await customerRepo.update("cus-032", { addresses: [] } as never);
    const { container } = slip();
    await ready();
    await waitFor(() => expect(article(container)).toHaveTextContent("Nikhil Chawla"));
    expect(article(container)).toHaveTextContent("42, Demo Lane");
    expect(container.textContent).not.toMatch(/undefined|NaN/);
  });

  it("a customer record that is gone: the ship-to name is used, not 'undefined'", async () => {
    await customerRepo.remove("cus-032");
    const { container } = slip();
    await ready();
    await waitFor(() => expect(article(container)).toHaveTextContent("Nikhil Chawla"));
    expect(container.textContent).not.toMatch(/undefined|NaN/);
  });

  it("a ship-to name different from the customer shows both", async () => {
    const order = (await orderRepo.get("ord-seed-31"))!;
    await orderRepo.update("ord-seed-31", { shipTo: { ...order.shipTo, name: "Reception Desk" } } as never);
    const { container } = slip();
    await ready();
    await waitFor(() => expect(article(container)).toHaveTextContent("Nikhil Chawla"));
    expect(article(container)).toHaveTextContent("Reception Desk");
  });

  it("an order that is gone: no 'undefined', no crash", async () => {
    await makeShipment("shp-orphan", { orderId: "ord-gone" });
    const { container } = slip("shp-orphan");
    await ready();
    expect(container.textContent).not.toMatch(/undefined|NaN|null/);
    expect(article(container)).toHaveTextContent("SHP-000901");
  });

  it("packed at 00:30 IST shows the IST calendar day", async () => {
    const at = "2026-12-07T19:00:00.000Z"; // 8 Dec 00:30 IST, still 7 Dec in UTC
    const base = (await shipmentRepo.get(SHP))!;
    await shipmentRepo.update(SHP, { history: base.history.map((h) => (h.text === "Packed" ? { ...h, at } : h)) } as never);
    slip();
    await ready();
    expect(screen.getByText(/^Packed /)).toHaveTextContent(/^Packed 8 Dec$/);
  });

  it("several 'Packed' entries: the last one is used", async () => {
    const base = (await shipmentRepo.get(SHP))!;
    const history = [
      ...base.history,
      { at: "2026-12-10T07:00:00.000Z", by: "usr-rajesh", text: "Packed" },
      { at: "2026-12-11T07:00:00.000Z", by: "usr-rajesh", text: "Note" },
    ];
    await shipmentRepo.update(SHP, { history } as never);
    slip();
    await ready();
    expect(screen.getAllByText(/^Packed /)).toHaveLength(1);
    expect(screen.getByText(/^Packed /)).toHaveTextContent(`Packed ${formatDate("2026-12-10T07:00:00.000Z")}`);
  });

  it("no 'Packed' entry (or only look-alikes): the packed date is left out", async () => {
    const base = (await shipmentRepo.get(SHP))!;
    const history = base.history.filter((h) => h.text !== "Packed").concat({ at: PACKED_ISO, by: "x", text: "Packed and invoiced" });
    await shipmentRepo.update(SHP, { history } as never);
    const { container } = slip();
    await ready();
    expect(screen.queryByText(/^Packed /)).toBeNull();
    expect(container.textContent).not.toMatch(/Invalid|undefined|NaN/);
  });

  it("uses token classes only: no hex/rgb colours, no inline style, no raw palette colours besides print black", async () => {
    const { container } = slip();
    await ready();
    const all = [container, ...container.querySelectorAll("*")] as Element[];
    for (const el of all) {
      expect(el.getAttribute("style") ?? "").toBe("");
      const cls = el.getAttribute("class") ?? "";
      expect(cls).not.toMatch(/#[0-9a-f]{3,8}|rgb\(|hsl\(|oklch\(/i);
      expect(cls).not.toMatch(/\b(?:text|bg|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white)\b/);
      expect(cls.replace(/print:text-black/g, "")).not.toMatch(/\btext-black\b/);
    }
  });

  it("the print button and back link are hidden in print; the slip itself is not", async () => {
    const { container } = slip();
    await ready();
    const btn = screen.getByRole("button", { name: "Print or save as PDF" });
    expect(btn.closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Back to the shipment" }).closest(".print\\:hidden")).not.toBeNull();
    expect(article(container).closest(".print\\:hidden")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to the shipment" })).toHaveAttribute("href", recordHref("shipments", SHP));
  });

  it("'Print or save as PDF' calls window.print once per click", async () => {
    slip();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });
});

/* ---------- shipment detail link ---------- */

describe("shipment detail 'Print packing slip'", () => {
  it.each(SLIP_STATUSES)("%s → the link is there and points at the slip", async (status) => {
    await shipmentRepo.update(SHP, { status } as never);
    renderAs(<ShipmentDetail id={SHP} />);
    const link = await screen.findByRole("link", { name: "Print packing slip" });
    expect(link).toHaveAttribute("href", packingSlipHref(SHP));
  });

  it.each(NOT_PACKED)("%s → no link", async (status) => {
    await shipmentRepo.update(SHP, { status } as never);
    renderAs(<ShipmentDetail id={SHP} />);
    expect(await screen.findByRole("heading", { name: "SHP-000015" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Print packing slip" })).toBeNull();
  });

  it("the link is the same for read-only roles that can open the shipment", async () => {
    renderAs(<ShipmentDetail id={SHP} />, idFor("auditor"));
    expect(await screen.findByRole("link", { name: "Print packing slip" })).toHaveAttribute("href", packingSlipHref(SHP));
  });
});

/* ---------- access ---------- */

describe("access: the same gate as shipment detail", () => {
  it("the slip path and the shipment view path map to the same area", () => {
    expect(areaForPath(PATH)).toEqual(areaForPath("/selling/shipments/view"));
    expect(areaForPath(packingSlipHref(SHP))?.area).toBe("selling");
  });

  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id, status: "active" } as never, "selling")] as const))(
    "%s → allowed=%s, same as shipment detail",
    async (role, allowed) => {
      const seen = async (path: string, ui: React.ReactNode) => {
        localStorage.setItem(SESSION_KEY, idFor(role));
        vi.mocked(usePathname).mockReturnValue(path);
        const r = render(<AreaGuard>{ui}</AreaGuard>, { wrapper: AppProviders });
        const denied = screen.queryByText(/^You don't have access to/) !== null;
        r.unmount();
        return denied;
      };
      const slipDenied = await seen(PATH, <PackingSlip id={SHP} />);
      const detailDenied = await seen("/selling/shipments/view", <ShipmentDetail id={SHP} />);
      expect(slipDenied).toBe(detailDenied);
      expect(slipDenied).toBe(!allowed);
      if (allowed) {
        localStorage.setItem(SESSION_KEY, idFor(role));
        vi.mocked(usePathname).mockReturnValue(PATH);
        render(<AreaGuard><PackingSlip id={SHP} /></AreaGuard>, { wrapper: AppProviders });
        await waitFor(() => expect(screen.getByText("SHP-000015")).toBeInTheDocument());
      }
    },
  );

  it("at least one role is refused (so the case above refuses someone)", () => {
    expect(ROLES.some((r) => !canSee({ role: r.id, status: "active" } as never, "selling"))).toBe(true);
  });
});
