import { fireEvent, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { loadPostingData, pendingPostings } from "@/src/modules/money/posting";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { orderRepo } from "../orders/data";
import { ShipmentDetail } from "../shipments/shipment-detail";
import { shipmentRepo } from "../shipments/repo";
import { useReturnAction } from "./actions";
import { customerReturnRepo } from "./data";
import { ReturnDetail } from "./return-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const SUPPORT = "usr-neha";
const ALL = { pageSize: 100_000 };
const PARCEL = "shp-seed-10"; // shipped 6 Dec, one line

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 18, 12) });
});
afterEach(() => vi.useRealTimers());

function actor(userId: string) {
  localStorage.setItem(SESSION_KEY, userId);
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  return renderHook(() => useReturnAction(), { wrapper }).result.current;
}

const ofParcel = async () => (await customerReturnRepo.list(ALL)).items.filter((r) => r.shipmentId === PARCEL);

describe("a lost parcel", () => {
  it("a double click makes one return; the refund then posts only the credit note, with no stock or cost of sales moving", async () => {
    const act = actor(SUPPORT);
    const stock = (await ledgerRepo.list(ALL)).items.length;
    const before = pendingPostings(await loadPostingData()).drafts.map((d) => d.source.key);
    const op = { kind: "lost", shipmentId: PARCEL, reason: "Courier says so" } as const;
    const [a, b] = await Promise.all([act(op), act(op)]);
    expect(a).toEqual(b);
    if (!a.ok) throw new Error(a.error);
    expect(await ofParcel()).toMatchObject([{ type: "lost", status: "inspected" }]);
    expect((await shipmentRepo.get(PARCEL))!.status).toBe("lost");

    expect(await act({ kind: "refund", id: a.id })).toMatchObject({ ok: true });
    expect((await ledgerRepo.list(ALL)).items.length).toBe(stock);
    const added = pendingPostings(await loadPostingData()).drafts.filter((d) => !before.includes(d.source.key));
    expect(added.map((d) => d.source.type)).toEqual(["credit-note"]);
  });

  it.each(["lost", "rto"] as const)("does not stop the delivered piece of the same item from coming back (%s)", async (type) => {
    const act = actor(SUPPORT);
    const sku = "sku-flex-jogger-sage-s";
    const order = (await orderRepo.get("ord-seed-26"))!; // two delivered, one already claimed by a return
    const [first] = (await customerReturnRepo.list(ALL)).items.filter((r) => r.orderId === order.id);
    // That earlier claim is now of a parcel that never arrived, so only one piece was delivered and it is free.
    await customerReturnRepo.update(first!.id, { type });
    const [parcel] = (await shipmentRepo.list({ ...ALL, filters: { orderId: order.id } })).items.filter((s) => s.status === "delivered" && s.lines.some((l) => l.skuId === sku));
    await shipmentRepo.update(parcel!.id, { lines: parcel!.lines.map((l) => (l.skuId === sku ? { ...l, qty: 1 } : l)) });
    vi.setSystemTime(new Date(2026, 11, 11, 12));
    expect(await act({ kind: "request", orderId: order.id, lines: [{ skuId: sku, qty: 1, reason: "defect" }] })).toMatchObject({ ok: true });
    expect((await orderRepo.get(order.id))!.lines[0].returnedQty).toBe(order.lines[0].returnedQty + 1);
  });

  it("is refused for a parcel that already has a return, writing nothing", async () => {
    const act = actor(SUPPORT);
    const [any] = (await customerReturnRepo.list(ALL)).items;
    await customerReturnRepo.update(any!.id, { shipmentId: PARCEL });
    expect(await act({ kind: "lost", shipmentId: PARCEL, reason: "Gone" })).toEqual({ ok: false, error: "This parcel already has a return." });
    expect((await shipmentRepo.get(PARCEL))!.status).toBe("shipped");
  });

  it("is refused for a user who may not update shipments, writing nothing", async () => {
    const act = actor("usr-anil");
    expect(await act({ kind: "lost", shipmentId: PARCEL, reason: "Gone" })).toMatchObject({ ok: false });
    expect(await ofParcel()).toEqual([]);
  });

  it("is marked from the shipment page, which links to the return; the return says nothing comes back", async () => {
    const page = renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
    fireEvent.change(await screen.findByLabelText("Why the parcel is lost"), { target: { value: "Courier says so" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark as lost" }));
    const link = await screen.findByRole("link", { name: "Open the return to refund the customer" });
    page.unmount();
    renderAs(<ReturnDetail id={new URL(link.getAttribute("href")!, "http://x").searchParams.get("id")!} />, SUPPORT);
    expect(await screen.findByText("Lost by the courier, nothing comes back.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refund as store credit" })).toBeTruthy();
  });
});
