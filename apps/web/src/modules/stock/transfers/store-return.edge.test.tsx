// E31.8 edge cases: a store return on the desktop, on the handheld and in the inspection queue, all on the real ledger.
import { balances, type Movement } from "@enzi/domain/stock/ledger";
import { dispatchTransfer, pickTransfer, receiveTransfer, type Step, type Transfer, type TransferCtx } from "@enzi/domain/stock/transfer";
import { transferPickRows } from "@enzi/domain/warehouse/pick";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { Receive } from "../../handheld/receive/receive";
import { InspectionQueue } from "../inspection/inspection-queue";
import { giveReason } from "../inspection/test-utils";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const WH = "loc-bhiwandi";
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const M = "sku-flex-jogger-sage-m";
const L = "sku-flex-jogger-sage-l";
const RAJESH = "usr-rajesh"; // warehouse
const MEERA = "usr-meera"; // quality control
const NUMBER = "TR-009031";
const ctx: TransferCtx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: "2026-12-14T10:00:00.000Z" };

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
const write = async (t: Transfer, run: (stock: Movement[]) => Step) => {
  const s = run(await ledger());
  if (!s.ok) throw new Error(s.error);
  await ledgerRepo.append(s.movements);
  return (await transferRepo.update(t.id, s.patch))!;
};
/** M x 5 and L x 2, picked and dispatched through the real steps. */
const sent = async (from: string, to: string) => {
  const lines = [{ skuId: M, qty: 5 }, { skuId: L, qty: 2 }];
  let t = await transferRepo.create({ number: NUMBER, fromLocationId: from, toLocationId: to, ownerId: "co-in", lines, status: "requested", requestedBy: "usr-sujith", requestedAt: ctx.at, history: [] });
  t = await write(t, (stock) => pickTransfer(t, transferPickRows(lines, stock, from, "co-in").rows, ctx));
  return write(t, (stock) => dispatchTransfer(t, ctx, stock));
};
/** What this transfer's own movements leave at a place, as "M:state:qty". */
const landed = async (t: Transfer, at: string) =>
  balances((await ledger()).filter((m) => m.refType === "transfer" && m.refId === t.id), { locationId: at }).map((r) => `${r.skuId === M ? "M" : "L"}:${r.state}:${r.qty}`).sort();
const status = async (t: Transfer) => (await transferRepo.get(t.id))!.status;

const desktop = async (t: Transfer, m: number) => {
  renderAs(<TransferDetail id={t.id} />, RAJESH);
  const receive = await screen.findByRole("button", { name: "Receive" });
  fireEvent.change(await screen.findByLabelText(/Flex Jogger · Sage · M/), { target: { value: String(m) } });
  fireEvent.click(receive);
  await waitFor(async () => expect(await status(t)).toMatch(/^received/));
};
const scanAll = (m: number) => {
  const input = screen.getByLabelText("Scan a carton or an item");
  for (const code of [...Array<string>(m).fill(M), L, L]) {
    fireEvent.change(input, { target: { value: code } });
    fireEvent.keyDown(input, { key: "Enter" });
  }
  fireEvent.click(screen.getByRole("button", { name: "Finish" }));
};
const handheld = async (t: Transfer, m: number) => {
  renderAs(<Receive />, RAJESH);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(NUMBER) }));
  scanAll(m);
  expect(await screen.findByText(/^Received/)).toBeInTheDocument();
  expect(await status(t)).toMatch(/^received/);
};

describe("edge: the desktop and the handheld land pieces the same way", () => {
  it.each<[string, string, string, number, string[]]>([
    ["store to warehouse, in full", BANDRA, WH, 5, ["L:awaiting-inspection:2", "M:awaiting-inspection:5"]],
    ["store to warehouse, short", BANDRA, WH, 3, ["L:awaiting-inspection:2", "M:awaiting-inspection:3", "M:on-the-way:2"]],
    ["warehouse to store", WH, BANDRA, 5, ["L:ready:2", "M:ready:5"]],
    ["store to store", BANDRA, KHAN, 5, ["L:ready:2", "M:ready:5"]],
  ])("%s", async (_, from, to, m, expected) => {
    for (const receive of [desktop, handheld]) {
      localStorage.clear();
      const t = await sent(from, to);
      await receive(t, m);
      await waitFor(async () => expect(await landed(t, to), receive.name).toEqual(expected));
      cleanup();
    }
  });
});

describe("edge: a store return in the inspection queue", () => {
  const card = async () => within(await screen.findByRole("table", { name: `Stock waiting on ${NUMBER}` }));
  const decide = async (action: "Pass" | "Hold" | "Reject", qty: number) => {
    const c = await card();
    fireEvent.change(c.getByRole("textbox", { name: /Sage · M Awaiting inspection$/ }), { target: { value: String(qty) } });
    fireEvent.click(c.getByRole("button", { name: new RegExp(`^${action} .*Sage · M Awaiting inspection$`) }));
    if (action !== "Pass") await giveReason();
  };
  /** Pieces of M with no bin that putaway offers, and pieces a new transfer could pick. */
  const usable = async () => {
    const mv = await ledger();
    return {
      putaway: putawayQueue(mv, WH).filter((r) => r.skuId === M && r.state === "ready").reduce((n, r) => n + r.qty, 0),
      pick: transferPickRows([{ skuId: M, qty: 1000 }], mv, WH, "co-in").rows.reduce((n, r) => n + r.qty, 0),
    };
  };

  it("received on the handheld: pass 2, hold 1, reject 2; only the passed pieces become usable", async () => {
    const t = await sent(BANDRA, WH);
    const before = await usable();
    await handheld(t, 5);
    expect(await usable()).toEqual(before);
    cleanup();

    renderAs(<InspectionQueue />, MEERA);
    expect(await screen.findByText(/^From Mumbai Bandra store · received /)).toBeInTheDocument();
    await decide("Pass", 2);
    await waitFor(async () => expect((await card()).getByRole("textbox", { name: /M Awaiting inspection$/ })).toHaveValue("3"));
    await decide("Hold", 1);
    await waitFor(async () => expect((await card()).getByRole("textbox", { name: /M Awaiting inspection$/ })).toHaveValue("2"));
    await decide("Reject", 2);
    await waitFor(async () => expect((await card()).queryByRole("textbox", { name: /M Awaiting inspection$/ })).toBeNull());

    expect(await landed(t, WH)).toEqual(["L:awaiting-inspection:2", "M:held:1", "M:ready:2", "M:rejected:2"]);
    expect(await usable()).toEqual({ putaway: before.putaway + 2, pick: before.pick + 2 });
  });

  it("pieces found on the desktop after a short receipt join the ones waiting", async () => {
    const t = await sent(BANDRA, WH);
    await desktop(t, 2);
    fireEvent.click(await screen.findByRole("button", { name: "Resolve the difference" }));
    const sheet = within(await screen.findByRole("dialog"));
    fireEvent.change(sheet.getByLabelText("Found"), { target: { value: "2" } });
    fireEvent.change(sheet.getByLabelText("Claim from the courier"), { target: { value: "1" } });
    fireEvent.click(sheet.getByRole("button", { name: "Resolve the difference" }));
    await waitFor(async () => expect(await status(t)).toBe("closed"));
    expect(await landed(t, WH)).toEqual(["L:awaiting-inspection:2", "M:awaiting-inspection:4"]);
    cleanup();

    renderAs(<InspectionQueue />, MEERA);
    expect((await card()).getByRole("textbox", { name: /M Awaiting inspection$/ })).toHaveValue("4");
  });

  it("a return received before this change stays ready and never shows up", async () => {
    const t = await sent(BANDRA, WH);
    await write(t, () => receiveTransfer(t, {}, ctx, { from: "warehouse", to: "warehouse" })); // the old landing: ready
    const size = (await ledger()).length;
    renderAs(<InspectionQueue />, MEERA);
    await screen.findByRole("heading", { level: 1, name: "Inspection" });
    expect(screen.queryByRole("table", { name: `Stock waiting on ${NUMBER}` })).toBeNull();
    expect(await landed(t, WH)).toEqual(["L:ready:2", "M:ready:5"]);
    expect(await ledger()).toHaveLength(size);
  });
});

describe("edge: the places are still loading", () => {
  it.each(["desktop", "handheld"] as const)("%s: waits without a crash or a Receive button, then lands the pieces right", async (where) => {
    const t = await sent(BANDRA, WH);
    const list = locationRepo.list.bind(locationRepo);
    let open = () => {};
    const gate = new Promise<void>((r) => (open = r));
    const slow = vi.spyOn(locationRepo, "list").mockImplementation(async (q) => {
      await gate;
      return list(q);
    });
    const { container } = renderAs(where === "desktop" ? <TransferDetail id={t.id} /> : <Receive />, RAJESH);
    await waitFor(() => expect(slow).toHaveBeenCalled());
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(container.querySelector("[aria-busy]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Receive|TR-009031/ })).toBeNull();

    open();
    if (where === "desktop") fireEvent.click(await screen.findByRole("button", { name: "Receive" }));
    else {
      fireEvent.click(await screen.findByRole("button", { name: new RegExp(NUMBER) }));
      scanAll(5);
    }
    await waitFor(async () => expect(await status(t)).toBe("received"));
    expect(await landed(t, WH)).toEqual(["L:awaiting-inspection:2", "M:awaiting-inspection:5"]);
  });
});
