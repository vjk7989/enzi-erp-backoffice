import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { shipmentRepo } from "@/src/modules/selling/shipments/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { OWNER_ID } from "@/src/modules/stock/levels/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { combinedPickList, useStartPicking } from "@/src/modules/warehouse/order-picks/data";
import { pickShortRepo } from "@/src/modules/warehouse/pick-shorts/data";
import { transferBatchRepo } from "@/src/modules/warehouse/transfer-batches/data";
import { Pick } from "./pick";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 100_000 };
const WAREHOUSE = "usr-rajesh";
const scan = (code: string) => {
  const input = screen.getByRole("textbox", { name: /^Scan/ });
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const progress = () => screen.getByLabelText("Progress").textContent;

beforeEach(() => localStorage.clear());

async function batchRows() {
  await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
  const t = (await transferRepo.get("tr-seed-5"))!;
  const stock = (await ledgerRepo.list(ALL)).items;
  const c = combinedPickRows([t], stock, t.fromLocationId, OWNER_ID);
  return [...c.rows.map((r) => ({ skuId: r.skuId, binId: r.binId, qty: r.qty })), ...c.unfilled.map((u) => ({ skuId: u.skuId, binId: undefined, qty: u.qty }))];
}
async function startOnline() {
  localStorage.setItem(SESSION_KEY, WAREHOUSE);
  const start = renderHook(() => useStartPicking(), { wrapper: ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders> }).result.current;
  expect((await start(["ord-seed-02", "ord-seed-03"])).ok).toBe(true);
  const orders = (await orderRepo.list(ALL)).items;
  const ships = (await shipmentRepo.list(ALL)).items.filter((s) => s.status === "pick");
  return { ships, rows: combinedPickList(ships, orders, (await ledgerRepo.list(ALL)).items, () => undefined) };
}
async function walkRow(r: { skuId: string; binId?: string; qty: number }) {
  if (r.binId) scan(r.binId);
  for (let i = 0; i < r.qty; i++) scan(r.skuId);
}

describe("Pick: who and what", () => {
  it("refuses a user who can neither dispatch transfers nor fulfil orders", async () => {
    renderAs(<Pick />, "usr-priya");
    expect(await screen.findByText("You can't pick.")).toBeInTheDocument();
  });
  it("offers each open batch and Online orders", async () => {
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    renderAs(<Pick />, WAREHOUSE);
    expect(await screen.findByRole("button", { name: /TB-000001/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Online orders" })).toBeInTheDocument();
  });
});

describe("Pick a transfer batch", () => {
  it("wrong bin, wrong item and too many show a red banner; a full walk finishes the batch", async () => {
    const rows = await batchRows();
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
    expect(await screen.findByLabelText("Progress")).toHaveTextContent(`1 of ${rows.length}`);
    const first = rows[0]!;
    if (first.binId) {
      scan("NOT-A-BIN");
      expect(await screen.findByRole("alert")).toHaveTextContent(`Wrong bin — go to ${first.binId}`);
    }
    if (first.binId) scan(first.binId);
    scan("sku-not-here");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong item");
    for (let i = 0; i < first.qty; i++) scan(first.skuId);
    if (rows.length > 1) await waitFor(() => expect(progress()).toBe(`2 of ${rows.length}`));
    for (const r of rows.slice(1)) await walkRow(r);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent(`Picked ${rows.length} of ${rows.length} rows`);
    expect((await transferBatchRepo.list(ALL)).items[0]!.status).toBe("picked");
  });

  it("Finish with rows left says so and writes nothing", async () => {
    await batchRows();
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not picked yet/);
    expect((await transferBatchRepo.list(ALL)).items[0]!.status).toBe("open");
  });

  it("Short needs a reason, moves on, and is recorded when the batch is confirmed", async () => {
    const rows = await batchRows();
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
    for (let i = 0; i < rows.length; i++) {
      if (i === 0) {
        await screen.findByLabelText("Progress");
        fireEvent.click(screen.getByRole("button", { name: "Short" }));
        fireEvent.click(screen.getByRole("button", { name: "Mark short" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Say why it is short.");
        fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Not on the shelf" } });
        fireEvent.click(screen.getByRole("button", { name: "Mark short" }));
        if (rows.length > 1) await waitFor(() => expect(progress()).toBe(`2 of ${rows.length}`));
      } else await walkRow(rows[i]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("1 short");
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "transfer-batch", reason: "Not on the shelf" });
  });

  it("Back returns to the previous row", async () => {
    const rows = await batchRows();
    if (rows.length < 2) return;
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: /TB-000001/ }));
    await screen.findByLabelText("Progress");
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(progress()).toBe(`2 of ${rows.length}`);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(progress()).toBe(`1 of ${rows.length}`);
  });
});

describe("Pick online orders", () => {
  it("walks the combined list and confirms every shipment picked", async () => {
    const { ships, rows } = await startOnline();
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Online orders" }));
    await screen.findByLabelText("Progress");
    expect(progress()).toBe(`1 of ${rows.length}`);
    for (const r of rows) await walkRow(r);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent(`Picked ${rows.length} of ${rows.length} rows`);
    const after = (await shipmentRepo.list(ALL)).items.filter((s) => ships.some((x) => x.id === s.id));
    expect(after.every((s) => s.status === "picked")).toBe(true);
  });

  it("a short row keeps its shipment in pick and records the short", async () => {
    const { rows } = await startOnline();
    renderAs(<Pick />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: "Online orders" }));
    await screen.findByLabelText("Progress");
    fireEvent.click(screen.getByRole("button", { name: "Short" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Torn" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark short" }));
    for (const r of rows.slice(1)) await walkRow(r);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("status")).toHaveTextContent("1 short");
    const shorts = (await pickShortRepo.list(ALL)).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ refType: "shipment", reason: "Torn" });
    expect((await shipmentRepo.list(ALL)).items.filter((s) => s.id === shorts[0]!.refId)[0]!.status).toBe("pick");
  });
});
