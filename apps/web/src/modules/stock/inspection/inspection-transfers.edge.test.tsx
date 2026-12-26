// E31.7 edge cases: transfers in the inspection queue. The transfer stock is written by hand as ledger rows.
import { balances, type NewMovement } from "@enzi/domain/stock/ledger";
import { toast } from "@enzi/ui";
import { configure, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ledgerRepo } from "../ledger/data";
import { transferRepo } from "../transfers/data";
import { useRelease, type ReleaseItem } from "./data";
import { InspectionQueue } from "./inspection-queue";
import { giveReason } from "./test-utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const QC = "usr-meera";
const WAREHOUSE = "usr-rajesh";
const PLACE = "loc-bhiwandi";
const GRN18 = "rcp-000018"; // XS: 20 awaiting inspection at Bhiwandi
const SHARED = "sku-flex-jogger-charcoal-xs";
const A = "sku-flex-jogger-sage-m"; // nothing awaiting or held in the seed
const B = "sku-flex-jogger-sage-l";
const AT = "2026-12-02T09:00:00.000Z";

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
});

const row = (skuId: string, qty: number, over: Partial<NewMovement> = {}): NewMovement => ({
  at: AT, by: "x", skuId, locationId: PLACE, ownerId: "co-in", state: "awaiting-inspection", kind: "opening", qty, ...over,
});

/** A received transfer whose pieces wait for inspection at Bhiwandi. */
const arrived = async (number: string, skus: Record<string, number>, over: { receivedAt?: string } = { receivedAt: AT }) => {
  const t = await transferRepo.create({
    number, fromLocationId: "loc-store-bandra", toLocationId: PLACE, ownerId: "co-in",
    lines: Object.entries(skus).map(([skuId, qty]) => ({ skuId, qty })),
    status: "received", requestedBy: "x", requestedAt: "2026-12-01T09:00:00.000Z",
    history: [{ at: AT, by: "x", text: "asked" }, { at: AT, by: "x", text: "received" }], ...over,
  });
  await ledgerRepo.append(Object.entries(skus).map(([s, q]) => row(s, q, { refType: "transfer", refId: t.id })));
  return t;
};
const putAway = (skuId: string, binId: string, qty: number) =>
  ledgerRepo.append([row(skuId, -qty, { kind: "bin-move", refType: "bin-move", refId: "p" }), row(skuId, qty, { kind: "bin-move", refType: "bin-move", refId: "p", binId })]);

const movements = async () => (await ledgerRepo.list(ALL)).items;
/** Undecided and decided pieces at the place as "state:bin:qty"; ready is read per document because the seed has ready stock. */
const atPlace = async (skuId: string) =>
  balances(await movements(), { skuId, locationId: PLACE })
    .filter((r) => r.state !== "ready" && r.state !== "reserved")
    .map((r) => `${r.state}:${r.binId ?? "-"}:${r.qty}`)
    .sort();
const ofDoc = async (id: string) =>
  balances((await movements()).filter((m) => m.refId === id)).map((r) => `${r.skuId === A ? "A" : r.skuId === B ? "B" : "S"}:${r.state}:${r.qty}`).sort();
const history = async (id: string) => (await transferRepo.get(id))!.history.map((h) => h.text);

const card = async (number: string) => within(await screen.findByRole("table", { name: `Stock waiting on ${number}` }));
const LABEL = { "awaiting-inspection": "Awaiting inspection", held: "Held" } as const;
const decide = async (number: string, action: "Pass" | "Hold" | "Reject", qty?: number, from: keyof typeof LABEL = "awaiting-inspection") => {
  const c = await card(number);
  if (qty !== undefined) fireEvent.change(await c.findByRole("textbox", { name: new RegExp(`${LABEL[from]}$`) }), { target: { value: String(qty) } });
  const button = await c.findByRole("button", { name: new RegExp(`^${action} .*${LABEL[from]}$`) });
  fireEvent.click(button);
  if (action !== "Pass") await giveReason();
  return button;
};
const item = (id: string, skuId: string, to: ReleaseItem["to"], qty: number, from: ReleaseItem["from"] = "awaiting-inspection"): ReleaseItem => ({
  source: { type: "transfer", id }, skuId, locationId: PLACE, ownerId: "co-in", from, to, defectTypeId: "def-stain", qty,
});
const releaser = async (user = QC) => {
  localStorage.setItem(SESSION_KEY, user);
  const { result } = renderHook(() => useRelease(), { wrapper: AppProviders });
  await waitFor(() => expect(result.current).toBeTypeOf("function"));
  return (items: ReleaseItem[]) => result.current(items);
};

describe("edge: deciding a transfer from its card", () => {
  it("passes a part, holds a part, then rejects the held piece; history goes at the end, like its other lines", async () => {
    const t = await arrived("TR-009001", { [A]: 5 });
    renderAs(<InspectionQueue />, QC);

    await decide("TR-009001", "Pass", 3);
    await waitFor(async () => expect(await history(t.id)).toHaveLength(3));
    expect(await ofDoc(t.id)).toEqual(["A:awaiting-inspection:2", "A:ready:3"]);

    await waitFor(async () => expect((await card("TR-009001")).getByRole("textbox")).toHaveValue("2"));
    await decide("TR-009001", "Hold");
    await waitFor(async () => expect((await card("TR-009001")).queryByRole("button", { name: /^Hold/ })).toBeNull());
    await decide("TR-009001", "Reject", undefined, "held");

    await waitFor(() => expect(screen.queryByRole("table", { name: /TR-009001/ })).toBeNull());
    expect(await ofDoc(t.id)).toEqual(["A:ready:3", "A:rejected:2"]);
    expect(await history(t.id)).toEqual(["asked", "received", "Inspection · 3 to ready", "Inspection · 2 to held", "Inspection · 2 to rejected"]);
    expect((await transferRepo.get(t.id))!.history.at(-1)!.by).toBe("Meera Iyer");
  });

  it("a second click while the first decision runs writes nothing more", async () => {
    const t = await arrived("TR-009001", { [A]: 5 });
    renderAs(<InspectionQueue />, QC);
    const button = await decide("TR-009001", "Reject", 1);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    fireEvent.click(button);
    await waitFor(async () => expect((await card("TR-009001")).getByRole("textbox")).toHaveValue("4"));
    expect(await ofDoc(t.id)).toEqual(["A:awaiting-inspection:4", "A:rejected:1"]);
    expect(await history(t.id)).toEqual(["asked", "received", "Inspection · 1 to rejected"]);
  });

  it("offers 1 up to what waits, and nothing outside it", async () => {
    await arrived("TR-009001", { [A]: 5 });
    renderAs(<InspectionQueue />, QC);
    const c = await card("TR-009001");
    const input = await c.findByRole("textbox");
    const pass = c.getByRole("button", { name: /^Pass/ });
    for (const [value, ok] of [["0", false], ["1", true], ["5", true], ["6", false], ["-1", false], ["1.5", false], ["", false]] as const) {
      fireEvent.change(input, { target: { value } });
      expect(pass.hasAttribute("disabled"), `quantity "${value}"`).toBe(!ok);
    }
  });
});

describe("edge: pieces already put away", () => {
  it.each<[string, [string, number][], number, string[]]>([
    ["all in one bin, part decided", [["B-1", 5]], 2, ["awaiting-inspection:B-1:3", "rejected:-:2"]],
    ["in two bins, more than the first holds", [["B-1", 2], ["B-2", 3]], 4, ["awaiting-inspection:B-2:1", "rejected:-:4"]],
    ["partly put away: the pieces still in receiving go first", [["B-1", 3]], 3, ["awaiting-inspection:B-1:2", "rejected:-:3"]],
  ])("%s", async (_, bins, qty, left) => {
    const t = await arrived("TR-009001", { [A]: 5 });
    for (const [bin, n] of bins) await putAway(A, bin, n);
    renderAs(<InspectionQueue />, QC);
    expect(await (await card("TR-009001")).findByRole("textbox")).toHaveValue("5");
    await decide("TR-009001", "Reject", qty);
    await waitFor(async () => expect(await history(t.id)).toContain(`Inspection · ${qty} to rejected`));
    expect(await atPlace(A)).toEqual(left);
    expect(await ofDoc(t.id)).toEqual([`A:awaiting-inspection:${5 - qty}`, `A:rejected:${qty}`]);
  });
});

describe("edge: the same SKU at the same place on two documents", () => {
  it("a transfer decision leaves the receipt unchanged, and a receipt decision leaves the transfer unchanged", async () => {
    const t = await arrived("TR-009001", { [SHARED]: 3 });
    const receipt = await receiptRepo.get(GRN18);
    const receiptStockBefore = await ofDoc(GRN18);
    renderAs(<InspectionQueue />, QC);

    await decide("TR-009001", "Reject");
    await waitFor(async () => expect(await history(t.id)).toHaveLength(3));
    expect(await ofDoc(t.id)).toEqual(["S:rejected:3"]);
    expect(await ofDoc(GRN18)).toEqual(receiptStockBefore);
    expect(await receiptRepo.get(GRN18)).toEqual(receipt);

    const transfer = await transferRepo.get(t.id);
    const xs = within((await card("GRN-000018")).getByRole("rowheader", { name: /Charcoal · XS$/ }).closest("tr")!);
    expect(xs.getByRole("textbox")).toHaveValue("20");
    fireEvent.click(xs.getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect((await receiptRepo.get(GRN18))!.history[0].text).toBe("Inspection · 20 to ready")); // receipts keep newest first
    expect(await transferRepo.get(t.id)).toEqual(transfer);
    expect(await ofDoc(t.id)).toEqual(["S:rejected:3"]);
  });

  it("two transfers keep their own pieces", async () => {
    const one = await arrived("TR-009001", { [A]: 3 });
    const two = await arrived("TR-009002", { [A]: 4 });
    renderAs(<InspectionQueue />, QC);
    await decide("TR-009002", "Hold");
    await waitFor(async () => expect(await history(two.id)).toHaveLength(3));
    expect(await ofDoc(one.id)).toEqual(["A:awaiting-inspection:3"]);
    expect(await ofDoc(two.id)).toEqual(["A:held:4"]);
    expect(await history(one.id)).toEqual(["asked", "received"]);
  });
});

describe("edge: a count after arrival", () => {
  const count = (qty: number, binId?: string) => ledgerRepo.append([row(A, qty, { kind: "count-correction", refType: "count", refId: "c", ...(binId ? { binId } : {}) })]);

  it("shows only what the place still holds, and that much can be decided from its bin", async () => {
    await arrived("TR-009001", { [A]: 5 });
    await putAway(A, "B-1", 5);
    await count(-3, "B-1");
    renderAs(<InspectionQueue />, QC);
    expect(await (await card("TR-009001")).findByRole("textbox")).toHaveValue("2");
    await decide("TR-009001", "Reject");
    await waitFor(() => expect(screen.queryByRole("table", { name: /TR-009001/ })).toBeNull());
    expect(await atPlace(A)).toEqual(["rejected:-:2"]);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([["to zero", -5], ["below zero", -6]])("a count %s leaves no card", async (_, qty) => {
    await arrived("TR-009001", { [A]: 5 });
    await arrived("TR-009002", { [B]: 1 });
    await count(qty);
    renderAs(<InspectionQueue />, QC);
    await card("TR-009002");
    expect(screen.queryByRole("table", { name: /TR-009001/ })).toBeNull();
  });
});

describe("edge: what the queue shows", () => {
  it("the card has the number as a link, the source place and the received date", async () => {
    const t = await arrived("TR-009001", { [A]: 5 });
    await arrived("TR-009002", { [B]: 1 }, {});
    renderAs(<InspectionQueue />, QC);
    expect((await screen.findByRole("link", { name: "TR-009001" })).getAttribute("href")).toContain(t.id);
    expect(screen.getByText("From Mumbai Bandra store · received 2 Dec")).toBeInTheDocument();
    expect(screen.getByText("From Mumbai Bandra store")).toBeInTheDocument(); // no date yet, no empty words
  });

  it("no card for a transfer with nothing to decide, and never a material", async () => {
    const material = "mat-gar-drift-jogger";
    await arrived("TR-009001", { [material]: 5 });
    await arrived("TR-009002", { [A]: 2, [material]: 5 });
    const ready = await arrived("TR-009003", { [B]: 2 });
    await ledgerRepo.append([row(B, -2, { kind: "state-change", refType: "transfer", refId: ready.id }), row(B, 2, { kind: "state-change", state: "ready", refType: "transfer", refId: ready.id })]);
    renderAs(<InspectionQueue />, QC);
    expect((await card("TR-009002")).getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.queryByRole("table", { name: /TR-009001|TR-009003/ })).toBeNull();
    expect(screen.getAllByRole("table").map((x) => x.querySelector("caption")!.textContent)).toEqual(["Stock waiting on GRN-000018", "Stock waiting on TR-009002"]);
  });

  it("a user without the right sees the card but cannot decide, and the release itself refuses", async () => {
    const t = await arrived("TR-009001", { [A]: 5 });
    renderAs(<InspectionQueue />, WAREHOUSE);
    const c = await card("TR-009001");
    expect(await c.findByText("View only")).toBeInTheDocument();
    expect(c.queryByRole("button")).toBeNull();
    const before = await movements();
    expect(await (await releaser(WAREHOUSE))([item(t.id, A, "ready", 5)])).toMatch(/Only quality control or the founder/);
    expect(await movements()).toEqual(before);
    expect(await history(t.id)).toEqual(["asked", "received"]);
  });
});

describe("edge: useRelease with transfers", () => {
  it("several items are one ledger batch and one history line per transfer", async () => {
    const one = await arrived("TR-009001", { [A]: 4 });
    const two = await arrived("TR-009002", { [B]: 2 });
    const release = await releaser();
    const append = vi.spyOn(ledgerRepo, "append");
    expect(await release([item(one.id, A, "rejected", 1), item(one.id, A, "ready", 3), item(two.id, B, "held", 2)])).toBeUndefined();
    expect(append).toHaveBeenCalledTimes(1);
    expect((await history(one.id)).slice(2)).toEqual(["Inspection · 3 to ready · 1 to rejected"]);
    expect((await history(two.id)).slice(2)).toEqual(["Inspection · 2 to held"]);
  });

  it("one item too many refuses all of them: no movement, no history", async () => {
    const t = await arrived("TR-009001", { [A]: 4, [B]: 2 });
    const release = await releaser();
    const before = await movements();
    expect(await release([item(t.id, A, "ready", 4), item(t.id, B, "ready", 3)])).toMatch(/Not enough stock/);
    expect(await movements()).toEqual(before);
    expect(await history(t.id)).toEqual(["asked", "received"]);
  });

  it("a transfer deleted while its card is open: the pieces are decided, nothing breaks, no other record changes", async () => {
    const t = await arrived("TR-009001", { [A]: 5 });
    renderAs(<InspectionQueue />, QC);
    await (await card("TR-009001")).findByRole("textbox");
    await transferRepo.remove(t.id);
    const others = (await transferRepo.list(ALL)).items;
    await decide("TR-009001", "Reject");
    await waitFor(() => expect(screen.queryByRole("table", { name: /TR-009001/ })).toBeNull());
    expect(await ofDoc(t.id)).toEqual(["A:rejected:5"]);
    expect((await transferRepo.list(ALL)).items).toEqual(others);
    expect(toast).not.toHaveBeenCalled();
  });

  it("an unknown transfer with no stock is refused by the ledger", async () => {
    const release = await releaser();
    const before = await movements();
    expect(await release([item("tr-ghost", A, "ready", 1)])).toMatch(/Not enough stock/);
    expect(await movements()).toEqual(before);
  });
});
