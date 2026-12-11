import { renderHook, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { messageRepo } from "@/src/modules/selling/messages/data";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { shipmentRepo, useShipmentAction } from "@/src/modules/selling/shipments/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { manifestRepo } from "./data";
import { ManifestDetail } from "./manifest-detail";
import { ManifestList } from "./manifest-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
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

/** Two shipments of one order (ord-seed-02), packed; and one only created. */
async function setup() {
  localStorage.setItem(SESSION_KEY, WAREHOUSE);
  const act = renderHook(() => useShipmentAction(), { wrapper: ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders> }).result.current;
  const ids: string[] = [];
  for (const qty of [1, 1]) {
    const made = await act({ kind: "create", orderId: "ord-seed-02", lines: [{ skuId: NAVY, qty }] });
    if (!made.ok) throw new Error(made.error);
    await act({ kind: "pick", id: made.id });
    await act({ kind: "pack", id: made.id });
    ids.push(made.id);
  }
  return ids;
}
const numberOf = async (id: string) => (await shipmentRepo.get(id))!.number;
const newManifest = async (shipmentIds: string[] = []) => {
  const m = await manifestRepo.create({ number: "MAN-000001", courier: "Delhivery", shipmentIds, status: "open" });
  return m.id;
};

describe("Manifest list", () => {
  it("creates a manifest for a demo courier and shows open and closed ones", async () => {
    renderAs(<ManifestList />, WAREHOUSE);
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Courier" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Blue Dart (demo)" }));
    fireEvent.click(screen.getByRole("button", { name: "New manifest" }));
    expect(await screen.findByRole("link", { name: "MAN-000001" })).toHaveAttribute("href", expect.stringContaining("/warehouse/manifests/view?id="));
    expect((await manifestRepo.list(ALL)).items[0]).toMatchObject({ courier: "Blue Dart", status: "open", shipmentIds: [] });
    fireEvent.click(screen.getByRole("radio", { name: "Closed" }));
    expect(await screen.findByText("No closed manifests.")).toBeInTheDocument();
  });
  it("offers no New manifest to someone who cannot fulfil orders", async () => {
    renderAs(<ManifestList />, "usr-priya");
    await screen.findByRole("radio", { name: "Open" });
    expect(screen.queryByRole("button", { name: "New manifest" })).not.toBeInTheDocument();
  });
});

describe("Manifest detail", () => {
  it("adds a packed shipment by number, ignores a duplicate, refuses unknown and unpacked ones, and removes", async () => {
    const [a] = await setup();
    const unpacked = await shipmentRepo.list(ALL).then((r) => r.items.find((s) => s.status === "shipped")!);
    const id = await newManifest();
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    const scan = await screen.findByLabelText("Shipment number");
    const number = await numberOf(a);
    fireEvent.change(scan, { target: { value: number } });
    fireEvent.keyDown(scan, { key: "Enter" });
    expect(await screen.findByRole("link", { name: number })).toBeInTheDocument();
    fireEvent.change(scan, { target: { value: number } });
    fireEvent.keyDown(scan, { key: "Enter" });
    await waitFor(async () => expect((await manifestRepo.get(id))!.shipmentIds).toEqual([a]));
    fireEvent.change(scan, { target: { value: "SHP-999999" } });
    fireEvent.keyDown(scan, { key: "Enter" });
    expect(await screen.findByText("We could not find shipment SHP-999999.")).toBeInTheDocument();
    fireEvent.change(scan, { target: { value: unpacked.number } });
    fireEvent.keyDown(scan, { key: "Enter" });
    expect(await screen.findByText("Only a packed shipment can go on a manifest")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Remove ${number}` }));
    await waitFor(async () => expect((await manifestRepo.get(id))!.shipmentIds).toEqual([]));
  });

  it("closes and hands over: ships every shipment in one ledger batch, then closes", async () => {
    const ids = await setup();
    const id = await newManifest(ids);
    const before = (await ledgerRepo.list(ALL)).items.length;
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    const button = await screen.findByRole("button", { name: "Close and hand over (demo)" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(async () => expect((await manifestRepo.get(id))!.status).toBe("closed"));
    const shipped = await Promise.all(ids.map((s) => shipmentRepo.get(s)));
    for (const s of shipped) expect(s).toMatchObject({ status: "shipped", carrier: "Delhivery", trackingNo: `DEMO-AWB-${s!.number}` });
    const sales = (await ledgerRepo.list(ALL)).items.slice(before);
    expect(sales.map((m) => [m.kind, m.qty])).toEqual([["sale", -1], ["sale", -1]]);
    const order = (await orderRepo.get("ord-seed-02"))!;
    expect(order.lines.find((l) => l.skuId === NAVY)!.shippedQty).toBe(2);
    expect((await manifestRepo.get(id))!.closedAt).toBeTruthy();
    const sent = (await messageRepo.list(ALL)).items.filter((m) => m.event === "shipped");
    expect(sent.map((m) => m.refId).sort()).toEqual([...ids].sort());
    expect(await screen.findByText(/^Closed /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close and hand over (demo)" })).not.toBeInTheDocument();
    for (const s of shipped) expect(screen.getByRole("link", { name: s!.number })).toHaveAttribute("href", expect.stringContaining(`/selling/shipments/view?id=${s!.id}`));
  });

  it("writes nothing and names the failing shipment when one cannot ship", async () => {
    const [a, b] = await setup();
    await shipmentRepo.update(b, { status: "picked" } as never);
    const id = await newManifest([a, b]);
    const before = (await ledgerRepo.list(ALL)).items.length;
    renderAs(<ManifestDetail id={id} />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Close and hand over (demo)" }));
    expect(await screen.findByText(new RegExp(`${await numberOf(b)}:`))).toBeInTheDocument();
    expect((await ledgerRepo.list(ALL)).items.length).toBe(before);
    expect((await shipmentRepo.get(a))!.status).toBe("packed");
    expect((await manifestRepo.get(id))!.status).toBe("open");
    expect((await messageRepo.list(ALL)).items.filter((m) => m.event === "shipped")).toEqual([]);
  });

  it("is read-only for someone who cannot fulfil orders", async () => {
    const [a] = await setup();
    const id = await newManifest([a]);
    renderAs(<ManifestDetail id={id} />, "usr-priya");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    const page = within(document.body);
    expect(page.queryByLabelText("Shipment number")).not.toBeInTheDocument();
    expect(page.queryByRole("button", { name: "Close and hand over (demo)" })).not.toBeInTheDocument();
  });
});
