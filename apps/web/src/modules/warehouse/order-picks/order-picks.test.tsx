import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { shipmentRepo } from "@/src/modules/selling/shipments/data";
import { pickShortRepo } from "../pick-shorts/data";
import { AppProviders } from "@/src/data/providers";
import { useStartPicking } from "./data";
import { OrderPicks } from "./order-picks";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const WAREHOUSE = "usr-rajesh";
const ALL = { pageSize: 100_000 };
const shipments = async () => (await shipmentRepo.list(ALL)).items;

beforeEach(() => localStorage.clear());

async function startFor(...numbers: string[]) {
  for (const n of numbers) fireEvent.click(await screen.findByRole("checkbox", { name: `Pick ${n}` }));
  fireEvent.click(screen.getByRole("button", { name: "Start picking" }));
}

describe("Orders to pick", () => {
  it("lists reserved orders and Start picking makes one shipment per selected order", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    const before = (await shipments()).length;
    await startFor("ENZ-100231", "ENZ-100232");
    await waitFor(async () => expect((await shipments()).length).toBe(before + 2));
    const made = (await shipments()).slice(before);
    expect(made.every((s) => s.status === "pick")).toBe(true);
    expect(new Set(made.map((s) => s.orderId)).size).toBe(2);
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Pick ENZ-100231" })).toBeNull());
    const list = await screen.findByRole("table", { name: "Combined pick list" });
    expect(within(list).getAllByRole("row").length).toBeGreaterThan(2);
  });
});

describe("Start picking is all or nothing", () => {
  it("creates nothing when one of the orders is refused", async () => {
    const { result } = renderHook(() => useStartPicking(), { wrapper: ({ children }) => <AppProviders>{children}</AppProviders> });
    const before = (await shipments()).length;
    const res = await result.current(["ord-seed-02", "nope"]);
    expect(res.ok).toBe(false);
    expect((await shipments()).length).toBe(before);
  });
});

describe("Pick list", () => {
  it("confirms fully picked shipments, keeps a short one in pick and records it", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    await startFor("ENZ-100231", "ENZ-100232");
    const list = await screen.findByRole("table", { name: "Combined pick list" });
    const rows = within(list).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    const text = rows.map((r) => r.textContent ?? "");
    const shortIdx = text.findIndex((t) => t.includes("ENZ-100232"));
    const okIdx = 1 - shortIdx;
    fireEvent.click(within(rows[okIdx]).getByRole("button", { name: /^Picked/ }));
    fireEvent.click(within(rows[shortIdx]).getByRole("button", { name: /^Short/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Give a reason");
    expect((await shipments()).filter((s) => s.status === "picked")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Reason,/), { target: { value: "Not on the shelf" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    await waitFor(async () => expect((await shipments()).filter((s) => s.status === "picked")).toHaveLength(1));
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "shipment", reason: "Not on the shelf", qty: 1 });
    expect((await shipments()).filter((s) => s.status === "pick")).toHaveLength(1);
  });
});

describe("To pack", () => {
  it("packs a picked shipment and issues its invoice", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    await startFor("ENZ-100232");
    fireEvent.click(await screen.findByRole("button", { name: /^Picked SHP/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    const pack = await screen.findByRole("button", { name: /^Pack SHP-/ });
    fireEvent.click(pack);
    await waitFor(async () => expect((await shipments()).some((s) => s.status === "packed" && s.invoiceId)).toBe(true));
  });
});

describe("access", () => {
  it("shows the read-only message to a user without order.fulfil", async () => {
    renderAs(<OrderPicks />, "usr-anil");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start picking" })).toBeNull();
  });
});
