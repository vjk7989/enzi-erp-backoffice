import type { UserRole } from "@enzi/domain";
import { MovementSchema, balances, onHand, transferIn } from "@enzi/domain/stock/ledger";
import { TransferSchema, missingQty } from "@enzi/domain/stock/transfer";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import movementSeed from "@/src/data/seed/stock/movements.json";
import transferMovements from "@/src/data/seed/stock/transfer-movements.json";
import seed from "@/src/data/seed/stock/transfers.json";
import { buildAttention } from "@/src/modules/attention/engine";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";
import { TransferForm } from "./transfer-form";
import { TransferList } from "./transfer-list";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const BA = "loc-store-bandra";
const READY = (sku: string, loc: string, state = "ready") => async () => onHand((await ledgerRepo.list({ pageSize: 100000 })).items, { skuId: sku, locationId: loc, state: state as never });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

describe("transfers seed", () => {
  const all = [...movementSeed, ...transferMovements].map((m) => MovementSchema.parse({ ...m, ...stamp }));
  it("has one transfer in each of requested, dispatched, received-short and closed, all valid", () => {
    const ts = seed.map((s) => TransferSchema.parse({ ...s, ...stamp }));
    expect(ts.map((t) => t.status)).toEqual(["closed", "received-short", "dispatched", "requested"]);
    expect(new Set(ts.map((t) => t.number)).size).toBe(4);
    const short = ts[1];
    expect(short.lines.reduce((s, l) => s + missingQty(l), 0)).toBe(3);
  });
  it("keeps every balance valid and matches the transfers", () => {
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
    // the closed transfer: 10 left, all 10 became ready
    expect(onHand(all.filter((m) => m.refId === "tr-seed-1"), { locationId: BA, state: "on-the-way" })).toBe(0);
    // the short one still has 3 on the way
    expect(onHand(all, { skuId: "sku-shift-hoodie-bone-m", locationId: BA, state: "on-the-way" })).toBe(3);
    expect(onHand(all, { locationId: "loc-store-jubilee", state: "on-the-way" })).toBe(22);
  });
});

describe("TransferList", () => {
  it("lists transfers with status chips, filters and searches", async () => {
    renderAs(<TransferList />);
    expect(await screen.findByRole("link", { name: "TR-000002" })).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-2");
    expect(screen.getByText(/1 transfer is waiting for a difference to be resolved \(3 pieces\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "On the way" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "TR-000002" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "TR-000003" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "TR-000004" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "TR-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "TR-000004" })).toBeInTheDocument();
  });
  it("shows New transfer to a store manager", async () => {
    renderAs(<TransferList />, "usr-priya");
    expect(await screen.findByRole("link", { name: "New transfer" })).toHaveAttribute("href", "/stock/transfers/new");
  });
});

describe("TransferForm", () => {
  it("prefills the SKU, hints what is available to send and requests the transfer", async () => {
    search = "sku=sku-pace-tee-ember-m";
    renderAs(<TransferForm />, "usr-priya");
    expect(await screen.findByText(/Available to send from Bhiwandi warehouse: 14/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await transferRepo.list({ pageSize: 100 })).items.find((t) => t.number === "TR-000009")!;
    expect(made).toMatchObject({ status: "requested", fromLocationId: "loc-bhiwandi", toLocationId: BA, lines: [{ skuId: "sku-pace-tee-ember-m", qty: 4 }] });
    expect(push.mock.calls[0][0]).toBe(`/stock/transfers/view?id=${made.id}`);
  });
  it("says what is missing when nothing is filled in", async () => {
    renderAs(<TransferForm />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: "Request the transfer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Add at least one line");
  });
  it("is read-only for the designer", async () => {
    renderAs(<TransferForm />, "usr-kabir");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });
});

describe("TransferForm unknown SKU", () => {
  it("shows a notice and starts with no line for a ?sku= that does not exist", async () => {
    search = "sku=sku-nope";
    renderAs(<TransferForm />, "usr-priya");
    expect(await screen.findByText(/We could not find the SKU sku-nope/)).toBeInTheDocument();
    expect(screen.queryByText(/Available to send from/)).not.toBeInTheDocument();
  });
});

describe("TransferDetail", () => {
  it("walks requested -> picked -> dispatched -> received, writing the ledger at each step", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    const wh = READY("sku-pace-tee-charcoal-m", "loc-bhiwandi");
    const before = await wh();
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-4"))?.status).toBe("picked"));
    expect(await wh()).toBe(before - 15);
    expect(await READY("sku-pace-tee-charcoal-m", "loc-bhiwandi", "reserved")()).toBe(15);
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-4"))?.status).toBe("dispatched"));
    expect(await wh()).toBe(before - 15);
    expect(await READY("sku-pace-tee-charcoal-m", "loc-bhiwandi", "reserved")()).toBe(0);
    expect(await READY("sku-pace-tee-charcoal-m", BA, "on-the-way")()).toBe(15);
  });

  it("a pick beyond ready stock is refused and nothing changes", async () => {
    await transferRepo.update("tr-seed-4", { lines: [{ skuId: "sku-pace-tee-charcoal-m", qty: 999 }] });
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/are ready in the bins/);
    expect((await transferRepo.get("tr-seed-4"))?.status).toBe("requested");
  });

  it("cancelling a picked transfer puts the reserved pieces back to ready", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    const ready = READY("sku-pace-tee-charcoal-m", "loc-bhiwandi");
    const before = await ready();
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-4"))?.status).toBe("picked"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the transfer" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel the transfer" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-4"))?.status).toBe("cancelled"));
    expect(await ready()).toBe(before);
    expect(await READY("sku-pace-tee-charcoal-m", "loc-bhiwandi", "reserved")()).toBe(0);
  });

  it("a store receives its own transfer short; excess is refused with 'Count again'", async () => {
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-sujith");
    await screen.findByRole("heading", { level: 1, name: "TR-000003" });
    const input = screen.getByLabelText(/Flex Jogger · Sage · M/);
    fireEvent.change(input, { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Count again");
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-3"))?.status).toBe("received-short"));
    expect(await READY("sku-flex-jogger-sage-m", "loc-store-jubilee")()).toBe(2 + 4);
    expect(await READY("sku-flex-jogger-sage-m", "loc-store-jubilee", "on-the-way")()).toBe(2);
  });

  it("another store cannot receive; the designer sees no actions", async () => {
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-priya"); // Priya works at Bandra, this goes to Hyderabad
    await screen.findByRole("heading", { level: 1, name: "TR-000003" });
    expect(screen.queryByRole("button", { name: "Receive" })).not.toBeInTheDocument();
  });

  it("the resolve sheet counts accounted pieces and closes the transfer only when every piece is accounted for", async () => {
    renderAs(<TransferDetail id="tr-seed-2" />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: "Resolve the difference" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("0 of 3 pieces accounted for")).toBeInTheDocument();
    const confirm = within(sheet).getByRole("button", { name: "Resolve the difference" });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(sheet).getByLabelText("Found"), { target: { value: "1" } });
    fireEvent.change(within(sheet).getByLabelText("Claim from the courier"), { target: { value: "1" } });
    expect(within(sheet).getByText("2 of 3 pieces accounted for")).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    fireEvent.change(within(sheet).getByLabelText("Write off"), { target: { value: "1" } });
    expect(within(sheet).getByText("3 of 3 pieces accounted for")).toBeInTheDocument();
    expect(confirm).toBeDisabled(); // a write-off needs a reason
    fireEvent.change(within(sheet).getByLabelText("Reason for the write-off"), { target: { value: "Water damage" } });
    fireEvent.click(confirm);
    await waitFor(async () => expect((await transferRepo.get("tr-seed-2"))?.status).toBe("closed"));
    expect(await READY("sku-shift-hoodie-bone-m", BA, "on-the-way")()).toBe(0);
    expect(await READY("sku-shift-hoodie-bone-m", BA)()).toBe(8 + 9 + 1);
    const adjustments = (await ledgerRepo.list({ pageSize: 100000 })).items.filter((m) => m.kind === "adjustment" && m.refId === "tr-seed-2");
    expect(adjustments.map((m) => m.reason).sort()).toEqual(["Water damage", "courier claim"]);
  });

  it("cancelling before dispatch writes nothing", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-priya");
    const total = (await ledgerRepo.list({ pageSize: 100000 })).total;
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the transfer" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel the transfer" }));
    await waitFor(async () => expect((await transferRepo.get("tr-seed-4"))?.status).toBe("cancelled"));
    expect((await ledgerRepo.list({ pageSize: 100000 })).total).toBe(total);
  });

  it("says so for an unknown transfer", async () => {
    renderAs(<TransferDetail id="nope" />);
    expect(await screen.findByText("We could not find this transfer.")).toBeInTheDocument();
  });
});

type Person = { id: string; name: string; role: UserRole; locationId?: string };

describe("attention item", () => {
  const ts = seed.map((s) => TransferSchema.parse({ ...s, ...stamp }));
  const users = [
    { id: "usr-sujith", name: "Sujith", role: "founder" as const },
    { id: "usr-rajesh", name: "Rajesh", role: "warehouse" as const },
    { id: "usr-priya", name: "Priya", role: "store" as const, locationId: BA },
  ];
  const data = { pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "", materialName: () => "", transfers: ts, locationName: (id: string) => (id === BA ? "Mumbai Bandra store" : id) };

  it("goes to the receiving store's manager with the deadline two days after receipt", () => {
    const items = buildAttention(data, users[0], "2026-12-10").filter((i) => i.kind === "transfer-short");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Transfer TR-000002 received 3 short: resolve the difference", ownerId: "usr-priya", dueAt: "2026-12-11", recordHref: "/stock/transfers/view?id=tr-seed-2" });
    expect(items[0].deadline).toBe("Due Friday");
  });
  it("goes to the warehouse when the destination has no store manager, and is gone once closed", () => {
    const toWarehouse = ts.map((t) => (t.status === "received-short" ? { ...t, toLocationId: "loc-bhiwandi" } : t));
    expect(buildAttention({ ...data, transfers: toWarehouse }, users[0], "2026-12-10").find((i) => i.kind === "transfer-short")?.ownerId).toBe("usr-rajesh");
    expect(buildAttention({ ...data, transfers: ts.map((t) => ({ ...t, status: "closed" as const })) }, users[0], "2026-12-10").filter((i) => i.kind === "transfer-short")).toEqual([]);
  });
  it("offers 'Resolve the difference' only to someone who can resolve it", () => {
    const label = (u: Person) => buildAttention(data, u, "2026-12-10").find((i) => i.kind === "transfer-short")?.actions[0].label;
    expect(label(users[2])).toBe("Resolve the difference");
    expect(label({ id: "x", name: "X", role: "designer" })).toBe("Open the transfer");
  });
});

describe("TransferDetail: a store return", () => {
  it("received on the desktop, waits for inspection", async () => {
    await transferRepo.update("tr-seed-3", { fromLocationId: "loc-store-jubilee", toLocationId: "loc-bhiwandi" });
    const sku = "sku-flex-jogger-sage-m";
    const lines = (await transferRepo.get("tr-seed-3"))!.lines;
    await ledgerRepo.append(lines.map((l) => transferIn({ skuId: l.skuId, locationId: "loc-bhiwandi", ownerId: "co-in", qty: l.pickedQty!, at: stamp.createdAt, by: "t", refType: "transfer", refId: "tr-seed-3" })));
    const ready = await READY(sku, "loc-bhiwandi")();
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Receive" }));
    await waitFor(async () => expect(await READY(sku, "loc-bhiwandi", "awaiting-inspection")()).toBe(6));
    expect(await READY(sku, "loc-bhiwandi")()).toBe(ready);
  });
});
