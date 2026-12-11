import { localToday } from "@enzi/domain";
import { orderStatus } from "@enzi/domain/sales/order";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { messageRepo } from "@/src/modules/selling/messages/data";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { shipmentRepo, useShipmentAction } from "@/src/modules/selling/shipments/data";
import { taxInvoiceRepo } from "@/src/modules/selling/tax-invoices/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { AreaGuard } from "@/src/shell/area-guard";
import { manifestRepo, useManifestAction } from "./data";
import { ManifestDetail } from "./manifest-detail";
import { ManifestList } from "./manifest-list";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/warehouse/manifests"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => localStorage.clear());

const WAREHOUSE = "usr-rajesh";
const ALL = { pageSize: 100_000 };
const NAVY = "sku-base-layer-navy-l";
const ORDER = "ord-seed-02";
const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

/** Two packed shipments of one order (1 piece each). */
async function setup() {
  localStorage.setItem(SESSION_KEY, WAREHOUSE);
  const act = renderHook(() => useShipmentAction(), { wrapper }).result.current;
  const ids: string[] = [];
  for (const qty of [1, 1]) {
    const made = await act({ kind: "create", orderId: ORDER, lines: [{ skuId: NAVY, qty }] });
    if (!made.ok) throw new Error(made.error);
    await act({ kind: "pick", id: made.id });
    await act({ kind: "pack", id: made.id });
    ids.push(made.id);
  }
  return ids;
}
const manifestAct = () => {
  localStorage.setItem(SESSION_KEY, WAREHOUSE);
  return renderHook(() => useManifestAction(), { wrapper }).result.current;
};
const numberOf = async (id: string) => (await shipmentRepo.get(id))!.number;
const newManifest = async (shipmentIds: string[] = [], over: object = {}) =>
  (await manifestRepo.create({ number: `MAN-00000${(await manifestRepo.list(ALL)).total + 1}`, courier: "Delhivery", shipmentIds, status: "open", ...over } as never)).id;

/** Everything close could write, for an all-or-nothing check. */
async function snapshot() {
  return {
    ledger: (await ledgerRepo.list(ALL)).items.length,
    shipments: JSON.stringify((await shipmentRepo.list(ALL)).items),
    order: JSON.stringify(await orderRepo.get(ORDER)),
    manifests: JSON.stringify((await manifestRepo.list(ALL)).items),
    shipped: (await messageRepo.list(ALL)).items.filter((m) => m.event === "shipped").length,
  };
}

async function scan(value: string) {
  const field = await screen.findByLabelText("Shipment number");
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
}

describe("repo (spec: enzi:v1:manifests, empty seed, MAN-000001)", () => {
  it("starts empty, numbers MAN-000001 then MAN-000002, stored under enzi:v1:manifests", async () => {
    expect((await manifestRepo.list(ALL)).total).toBe(0);
    const act = manifestAct();
    const a = await act({ kind: "create", courier: "Delhivery" });
    const b = await act({ kind: "create", courier: "DTDC" });
    expect(a.ok && b.ok).toBe(true);
    const numbers = (await manifestRepo.list(ALL)).items.map((m) => m.number).sort();
    expect(numbers).toEqual(["MAN-000001", "MAN-000002"]);
    expect(localStorage.getItem("enzi:v1:manifests")).toContain("MAN-000002");
  });

  it("refuses a courier outside DEMO_COURIERS and saves nothing", async () => {
    const act = manifestAct();
    const r = await act({ kind: "create", courier: "FedEx" as never }).then((o) => o.ok, () => false);
    expect(r).toBe(false);
    expect((await manifestRepo.list(ALL)).total).toBe(0);
  });

  it("an unknown manifest id is refused for add, remove and close", async () => {
    const act = manifestAct();
    for (const op of [{ kind: "add", id: "man-x", number: "SHP-000001" }, { kind: "remove", id: "man-x", shipmentId: "s" }, { kind: "close", id: "man-x" }] as const)
      expect(await act(op)).toEqual({ ok: false, error: "We could not find this manifest." });
  });
});

describe("adding shipments (AC: scan/type shipment numbers)", () => {
  it("accepts a lower-case number with surrounding spaces", async () => {
    const [a] = await setup();
    const id = await newManifest();
    const r = await manifestAct()({ kind: "add", id, number: `  ${(await numberOf(a)).toLowerCase()}  ` });
    expect(r.ok).toBe(true);
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([a]);
  });

  it("refuses an unknown number with the typed number in the message, and a number with an inner space", async () => {
    await setup();
    const id = await newManifest();
    const act = manifestAct();
    expect(await act({ kind: "add", id, number: " shp-999999 " })).toEqual({ ok: false, error: "We could not find shipment shp-999999." });
    expect((await act({ kind: "add", id, number: "SHP- 000001" })).ok).toBe(false);
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([]);
  });

  it.each(["pick", "picked", "shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received"])("refuses a shipment in status %s", async (status) => {
    const [a] = await setup();
    await shipmentRepo.update(a, { status } as never);
    const id = await newManifest();
    expect(await manifestAct()({ kind: "add", id, number: await numberOf(a) })).toEqual({ ok: false, error: "Only a packed shipment can go on a manifest" });
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([]);
  });

  it("refuses a shipment already on another open manifest", async () => {
    const [a] = await setup();
    await newManifest([a]);
    const id = await newManifest();
    expect(await manifestAct()({ kind: "add", id, number: await numberOf(a) })).toEqual({ ok: false, error: "This shipment is already on another open manifest" });
  });

  it("allows a shipment that is only on a closed manifest", async () => {
    const [a] = await setup();
    await newManifest([a], { status: "closed", closedAt: "2026-12-01T10:00:00.000Z" });
    const id = await newManifest();
    expect((await manifestAct()({ kind: "add", id, number: await numberOf(a) })).ok).toBe(true);
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([a]);
  });

  it("remove then re-add works, and the order of adds is kept", async () => {
    const [a, b] = await setup();
    const id = await newManifest();
    const act = manifestAct();
    await act({ kind: "add", id, number: await numberOf(a) });
    await act({ kind: "add", id, number: await numberOf(b) });
    await act({ kind: "remove", id, shipmentId: a });
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([b]);
    expect((await act({ kind: "add", id, number: await numberOf(a) })).ok).toBe(true);
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([b, a]);
  });

  it("removing a shipment that is not on the manifest changes nothing", async () => {
    const [a] = await setup();
    const id = await newManifest([a]);
    expect((await manifestAct()({ kind: "remove", id, shipmentId: "shp-nope" })).ok).toBe(true);
    expect((await manifestRepo.get(id))!.shipmentIds).toEqual([a]);
  });

  it("shows the refusal in the scan field and clears it on the next good scan", async () => {
    const [a] = await setup();
    const id = await newManifest();
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    await scan("shp-999999");
    expect(await screen.findByText("We could not find shipment shp-999999.")).toBeInTheDocument();
    const number = await numberOf(a);
    await scan(number.toLowerCase());
    expect(await screen.findByRole("link", { name: number })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("We could not find shipment shp-999999.")).not.toBeInTheDocument());
  });
});

describe("closing (AC: one ledger batch, all-or-nothing, error names the shipment)", () => {
  it("refuses an empty manifest and writes nothing; the button is disabled", async () => {
    const id = await newManifest();
    const before = await snapshot();
    expect(await manifestAct()({ kind: "close", id })).toEqual({ ok: false, error: "Add at least one shipment before closing" });
    expect(await snapshot()).toEqual(before);
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    expect(await screen.findByRole("button", { name: "Close and hand over (demo)" })).toBeDisabled();
    expect(screen.getByText("No shipments on this manifest yet.")).toBeInTheDocument();
  });

  it("two shipments of one order: one append, order shipped, invoices untouched, DEMO-AWB tracking, today, one message each", async () => {
    const ids = await setup();
    const id = await newManifest(ids, { courier: "Blue Dart" });
    const invoicesBefore = (await taxInvoiceRepo.list(ALL)).total;
    const invoiceIds = await Promise.all(ids.map(async (s) => (await shipmentRepo.get(s))!.invoiceId));
    const ledgerBefore = (await ledgerRepo.list(ALL)).items.length;
    const append = vi.spyOn(ledgerRepo, "append");
    try {
      expect(await manifestAct()({ kind: "close", id })).toEqual({ ok: true, id });
      expect(append).toHaveBeenCalledTimes(1);
    } finally {
      append.mockRestore();
    }
    expect((await ledgerRepo.list(ALL)).items.slice(ledgerBefore).map((m) => [m.kind, m.qty, m.refId])).toEqual([["sale", -1, ORDER], ["sale", -1, ORDER]]);
    const shipped = await Promise.all(ids.map((s) => shipmentRepo.get(s)));
    shipped.forEach((s, i) => {
      expect(s).toMatchObject({ status: "shipped", carrier: "Blue Dart", trackingNo: `DEMO-AWB-${s!.number}`, shippedAt: localToday() });
      expect(s!.trackingNo).toMatch(/^DEMO-AWB-SHP-\d{6}$/);
      expect(s!.invoiceId).toBe(invoiceIds[i]);
    });
    expect((await taxInvoiceRepo.list(ALL)).total).toBe(invoicesBefore);
    const order = (await orderRepo.get(ORDER))!;
    expect(order.lines.find((l) => l.skuId === NAVY)).toMatchObject({ shippedQty: 2, reservedQty: 0 });
    const orderShipments = (await shipmentRepo.list(ALL)).items.filter((s) => s.orderId === ORDER);
    expect(orderStatus(order, orderShipments)).toBe("shipped");
    const m = (await manifestRepo.get(id))!;
    expect(m.status).toBe("closed");
    expect(Number.isNaN(Date.parse(m.closedAt!))).toBe(false);
    const sent = (await messageRepo.list(ALL)).items.filter((x) => x.event === "shipped");
    expect(sent).toHaveLength(ids.length);
    expect(sent.map((x) => x.refId).sort()).toEqual([...ids].sort());
  });

  it("the first shipment unshippable (status changed elsewhere): nothing written, error names it", async () => {
    const [a, b] = await setup();
    const id = await newManifest([a, b]);
    await shipmentRepo.update(a, { status: "shipped" } as never);
    const before = await snapshot();
    const r = await manifestAct()({ kind: "close", id });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(new RegExp(`^${await numberOf(a)}: `));
    expect(await snapshot()).toEqual(before);
  });

  it("the second shipment loses its reservation on the order: nothing written, error names the second", async () => {
    const [a, b] = await setup();
    const id = await newManifest([a, b]);
    const order = (await orderRepo.get(ORDER))!;
    await orderRepo.update(ORDER, { lines: order.lines.map((l) => (l.skuId === NAVY ? { ...l, reservedQty: 1 } : l)) } as never);
    const before = await snapshot();
    const r = await manifestAct()({ kind: "close", id });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(new RegExp(`^${await numberOf(b)}: `));
    expect(await snapshot()).toEqual(before);
  });

  it("a shipment id that no longer exists: refused, nothing written", async () => {
    const [a] = await setup();
    const id = await newManifest([a, "shp-gone"]);
    const before = await snapshot();
    expect(await manifestAct()({ kind: "close", id })).toEqual({ ok: false, error: "A shipment on this manifest could not be found." });
    expect(await snapshot()).toEqual(before);
  });

  it("three parallel close calls join into one: one batch, one close, messages = shipments", async () => {
    const ids = await setup();
    const id = await newManifest(ids);
    const ledgerBefore = (await ledgerRepo.list(ALL)).items.length;
    const act = manifestAct();
    const results = await Promise.all([act({ kind: "close", id }), act({ kind: "close", id }), act({ kind: "close", id })]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await ledgerRepo.list(ALL)).items.length - ledgerBefore).toBe(2);
    expect((await messageRepo.list(ALL)).items.filter((m) => m.event === "shipped")).toHaveLength(2);
  });

  it("a triple click on Close in the page ships once", async () => {
    const ids = await setup();
    const id = await newManifest(ids);
    const ledgerBefore = (await ledgerRepo.list(ALL)).items.length;
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    const button = await screen.findByRole("button", { name: "Close and hand over (demo)" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText(/^Closed /)).toBeInTheDocument();
    expect((await ledgerRepo.list(ALL)).items.length - ledgerBefore).toBe(2);
    expect((await messageRepo.list(ALL)).items.filter((m) => m.event === "shipped")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("after close: add, remove and close again are refused and nothing changes", async () => {
    const [a, b] = await setup();
    const id = await newManifest([a]);
    const act = manifestAct();
    expect((await act({ kind: "close", id })).ok).toBe(true);
    const before = await snapshot();
    expect(await act({ kind: "add", id, number: await numberOf(b) })).toEqual({ ok: false, error: "This manifest is closed" });
    expect(await act({ kind: "remove", id, shipmentId: a })).toEqual({ ok: false, error: "This manifest is closed" });
    expect(await act({ kind: "close", id })).toEqual({ ok: false, error: "This manifest is already closed" });
    expect(await snapshot()).toEqual(before);
  });
});

describe("roles", () => {
  it.each([["usr-sujith"], ["usr-rajesh"]])("%s (order.fulfil) can scan, remove and close", async (user) => {
    const [a] = await setup();
    const id = await newManifest([a]);
    renderAs(<ManifestDetail id={id} />, user);
    expect(await screen.findByLabelText("Shipment number")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close and hand over (demo)" })).toBeEnabled();
    expect(screen.getByRole("button", { name: `Remove ${await numberOf(a)}` })).toBeInTheDocument();
    expect(screen.queryByText("You can view this but not change it.")).not.toBeInTheDocument();
  });

  it.each([["usr-meera"], ["usr-anil"], ["usr-aditi"], ["usr-kabir"], ["usr-farah"], ["usr-priya"], ["usr-neha"]])("%s sees the manifest read-only", async (user) => {
    const [a] = await setup();
    const id = await newManifest([a]);
    renderAs(<ManifestDetail id={id} />, user);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Shipment number")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Close and hand over|Remove/ })).not.toBeInTheDocument();
  });

  it.each([["usr-meera"], ["usr-anil"], ["usr-neha"]])("%s gets no courier picker or New manifest on the list", async (user) => {
    renderAs(<ManifestList />, user);
    await screen.findByRole("radio", { name: "Open" });
    expect(screen.queryByRole("combobox", { name: "Courier" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New manifest" })).not.toBeInTheDocument();
  });

  const guard = (userId: string) => {
    localStorage.setItem(SESSION_KEY, userId);
    vi.mocked(usePathname).mockReturnValue("/warehouse/manifests");
    return render(
      <AreaGuard>
        <p>the page</p>
      </AreaGuard>,
      { wrapper: AppProviders },
    );
  };
  it.each([["usr-kabir"], ["usr-farah"], ["usr-priya"], ["usr-neha"]])("%s is stopped at the warehouse area guard", (user) => {
    guard(user);
    expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByText("the page")).not.toBeInTheDocument();
  });
  it.each([["usr-sujith"], ["usr-aditi"], ["usr-meera"], ["usr-rajesh"], ["usr-anil"]])("%s passes the warehouse area guard", (user) => {
    guard(user);
    expect(screen.getByText("the page")).toBeInTheDocument();
  });
});

describe("display", () => {
  it("list shows no undefined or NaN for open and closed manifests", async () => {
    const [a] = await setup();
    await newManifest([a]);
    await newManifest([], { status: "closed", closedAt: "2026-12-01T10:00:00.000Z", courier: "DTDC" });
    renderAs(<ManifestList />, WAREHOUSE);
    expect(await screen.findByRole("link", { name: "MAN-000001" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
    fireEvent.click(screen.getByRole("radio", { name: "Closed" }));
    expect(await screen.findByRole("link", { name: "MAN-000002" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "MAN-000001" })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });

  it("closed manifest shows linked shipments and the close time, no edit controls, no undefined or NaN", async () => {
    const ids = await setup();
    const id = await newManifest(ids);
    expect((await manifestAct()({ kind: "close", id })).ok).toBe(true);
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    const subtitle = await screen.findByText(/^Closed \S/);
    expect(subtitle.textContent).not.toMatch(/undefined|NaN|Invalid/);
    for (const s of ids) expect(screen.getByRole("link", { name: await numberOf(s) })).toHaveAttribute("href", expect.stringContaining(s));
    expect(screen.queryByLabelText("Shipment number")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove|Close and hand over/ })).not.toBeInTheDocument();
    expect(screen.queryByText("You can view this but not change it.")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });

  it("an unknown manifest id shows a not-found state with a way back", async () => {
    renderAs(<ManifestDetail id="man-missing" />, WAREHOUSE);
    expect(await screen.findByText("We could not find this manifest.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to manifests" })).toHaveAttribute("href", "/warehouse/manifests");
  });
});
