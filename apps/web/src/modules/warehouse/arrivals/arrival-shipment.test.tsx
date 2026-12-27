import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { claimTotals } from "@enzi/domain/procurement/receipt";
import { incomingState } from "@enzi/domain/warehouse/incoming";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptHooks, receiptRepo } from "@/src/modules/buying/receipts/data";
import { ReceiptForm } from "@/src/modules/buying/receipts/receipt-form";
import { createIncomingNow, endIncomingNow, incomingRepo } from "@/src/modules/buying/shipments/data";
import { IncomingDetail } from "@/src/modules/buying/shipments/detail";
import { ReceiveGoods } from "@/src/modules/handheld/receive-goods/receive-goods";
import { ArrivalForm } from "./arrival-form";
import { arrivalHooks, arrivalRepo } from "./data";

let search = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }));

const ALL = { pageSize: 10_000 };
const founder = () => ({ user: { id: "usr-sujith", name: "Sujith", role: "founder" } as never, at: "2026-12-15T04:00:00.000Z" });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  search = "";
});
afterEach(cleanup);

/** 1,000 m of Ember jersey (kept in kilos) in one line, 400 of them on a shipment; `extra` adds a line that is not on it. */
async function shipment(extra = false) {
  const base = (await poRepo.get("po-in-000212"))!;
  const line = { ...base.lines[0]!, id: "po-x-l1", uom: "m" as const, qty: 1000, receivedQty: 0 };
  await poRepo.createWithId("po-x", { ...base, number: "PO-IN-900001", status: "confirmed", lines: extra ? [line, { ...line, id: "po-x-l2", qty: 50 }] : [line] });
  const made = await createIncomingNow({ mode: "road", carrier: "Gati", transportNo: "G-1", lines: [{ poId: "po-x", poLineId: "po-x-l1", qty: 400 }], planned: { departed: "2026-12-16", landed: "2026-12-17", cleared: "2026-12-18", arrives: "2026-12-20" } }, founder());
  if (!made.ok) throw new Error(made.error);
  return made.patch;
}

async function recordArrival(id: string) {
  search = `shipment=${id}&po=po-x`;
  renderAs(<ArrivalForm />);
  expect(await screen.findByLabelText("Carrier")).toHaveValue("Gati");
  expect(screen.getByLabelText("LR or airway bill number")).toHaveValue("G-1");
  fireEvent.change(screen.getByLabelText("Vehicle number"), { target: { value: "MH12 AB 1" } });
  fireEvent.change(screen.getByLabelText("Cartons"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Record arrival" }));
}
const mine = async (id: string) => (await arrivalRepo.list(ALL)).items.filter((a) => a.shipmentId === id);
const receiptOf = async (arrivalId: string) => (await receiptRepo.list(ALL)).items.find((r) => r.arrivalId === arrivalId);

describe("arrival and receipt from a shipment", () => {
  it("receipt form: 400 shipped, 390 received is 10 short; the shipment reads Received; a second truck can follow", async () => {
    const s = await shipment(true);
    await recordArrival(s.id);
    await waitFor(async () => expect(await mine(s.id)).toHaveLength(1));
    const [a] = await mine(s.id);
    expect(a!.crossBorder).toBe(s.crossBorder);
    cleanup();

    search = `po=po-x&arrival=${a!.id}`;
    renderAs(<ReceiptForm />, "usr-rajesh");
    expect(await screen.findByLabelText("Shipped per dispatch note, line 1")).toHaveValue("400");
    expect(screen.getByLabelText("Quantity received, line 1")).toHaveValue("400");
    expect(screen.getByLabelText("Quantity received, line 2")).toHaveValue("0");
    expect(screen.getByLabelText("Shipped per dispatch note, line 2")).toHaveValue("0");
    fireEvent.change(screen.getByLabelText("Quantity received, line 1"), { target: { value: "390" } });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(async () => expect((await receiptOf(a!.id))?.status).toBe("posted"), { timeout: 5000 });
    expect(claimTotals((await receiptOf(a!.id))!).short).toBe(10);
    expect(incomingState((await incomingRepo.get(s.id))!, await mine(s.id), (await receiptRepo.list(ALL)).items)).toBe("received");
    cleanup();

    search = "";
    renderAs(<IncomingDetail id={s.id} />);
    expect(await screen.findByRole("link", { name: "Record arrival for PO-IN-900001" })).toHaveAttribute("href", `/warehouse/arrivals/new?shipment=${s.id}&po=po-x`);
    cleanup();
    await recordArrival(s.id);
    await waitFor(async () => expect(await mine(s.id)).toHaveLength(2));
  }, 30_000);

  it.each([
    ["first", 0, "400"],
    ["second", 390, "10"],
  ])("receipt form, %s truck: lists in memory from before it do not set the quantities, and a refetch keeps what was typed", async (_which, came, want) => {
    const s = await shipment();
    let client!: QueryClient;
    /** Fills the memory with the lists as they are now, as the pages before the form do. */
    function Before() {
      client = useQueryClient();
      const lists = [arrivalHooks.useList({ pageSize: 10_000 }), receiptHooks.useList({ pageSize: 10_000 })];
      return <p>{lists.every((l) => l.data) ? "read" : "reading"}</p>;
    }
    const view = renderAs(<Before />, "usr-rajesh");
    await screen.findByText("read");

    const base = (await arrivalRepo.get("arr-seed-2"))!;
    const truck = (id: string) => arrivalRepo.createWithId(id, { ...base, number: `ARR-9000${id.slice(-2)}`, poId: "po-x", shipmentId: s.id });
    if (came) {
      await truck("arr-x-01");
      const old = (await receiptRepo.list(ALL)).items[0]!;
      await receiptRepo.createWithId("rc-x", { ...old, number: "GRN-900001", status: "posted", poId: "po-x", arrivalId: "arr-x-01", lines: [{ poLineId: "po-x-l1", materialId: "mat-fab-jer-emb", uom: "m", qty: came, qc: "awaiting-inspection" }] });
    }
    await truck("arr-x-02");

    search = "po=po-x&arrival=arr-x-02";
    view.rerender(
      <AppProviders>
        <ReceiptForm />
      </AppProviders>,
    );
    const received = await screen.findByLabelText("Quantity received, line 1");
    expect(received).toHaveValue(want);
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue(want);

    fireEvent.change(received, { target: { value: "7" } });
    await act(() => client.invalidateQueries());
    expect(screen.getByLabelText("Quantity received, line 1")).toBe(received);
    expect(received).toHaveValue("7");
  });

  it("handheld: expects 400 and posts 390 as 10 short", async () => {
    const s = await shipment();
    await recordArrival(s.id);
    await waitFor(async () => expect(await mine(s.id)).toHaveLength(1));
    const [a] = await mine(s.id);
    cleanup();

    renderAs(<ReceiveGoods />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`${a!.number} · PO-IN-900001`) }));
    expect(await screen.findByText(/expected 400 · good 0 · damaged 0/)).toHaveTextContent("400 short");
    const plus = screen.getByRole("button", { name: /^One more .* good$/ });
    for (let i = 0; i < 390; i++) fireEvent.click(plus);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    await waitFor(async () => expect((await receiptOf(a!.id))?.status).toBe("posted"), { timeout: 5000 });
    expect(claimTotals((await receiptOf(a!.id))!).short).toBe(10);
  }, 60_000);

  it.each([
    ["ish-seed-1", "po-in-000213", 3],
    ["ish-seed-2", "po-sg-000003", 7],
  ])("lists the papers of %s as its page does: %s asks for %i", async (id, po, n) => {
    search = `shipment=${id}&po=${po}`;
    renderAs(<ArrivalForm />);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(n);
  });

  it("refuses to save when the shipment was cancelled meanwhile", async () => {
    const s = await shipment();
    search = `shipment=${s.id}&po=po-x`;
    renderAs(<ArrivalForm />);
    await screen.findByLabelText("Carrier");
    expect((await endIncomingNow(s.id, "cancelled", "Not coming", founder())).ok).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Record arrival" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`${s.number} is cancelled, so no arrival can be recorded for it.`);
    expect(await mine(s.id)).toHaveLength(0);
  });
});
