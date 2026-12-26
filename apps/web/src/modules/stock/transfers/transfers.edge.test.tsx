import type { UserRole } from "@enzi/domain";
import { MovementSchema, balances, onHand, validateMovementBatch, type Movement } from "@enzi/domain/stock/ledger";
import { TransferSchema, missingQty, type Transfer } from "@enzi/domain/stock/transfer";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import openingSeed from "@/src/data/seed/stock/movements.json";
import transferMovements from "@/src/data/seed/stock/transfer-movements.json";
import seed from "@/src/data/seed/stock/transfers.json";
import { buildAttention } from "@/src/modules/attention/engine";
import { NeedsAttention } from "@/src/modules/attention/needs-attention";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { styleRepo } from "../styles/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";
import { TransferForm } from "./transfer-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/stock/transfers",
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const BA = "loc-store-bandra";
const JU = "loc-store-jubilee";
const BH = "loc-bhiwandi";
const ledger = async () => (await ledgerRepo.list({ pageSize: 100000 })).items;
const qty = async (sku: string, loc: string, state = "ready") => onHand(await ledger(), { skuId: sku, locationId: loc, state: state as never });
const status = async (id: string) => (await transferRepo.get(id))?.status;
const ACTIONS = ["Pick", "Dispatch", "Receive", "Resolve the difference", "Cancel the transfer"];

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

describe("transfer seed edges", () => {
  const opening = openingSeed.map((m) => MovementSchema.parse({ ...m, ...stamp }));
  const extra = transferMovements.map((m) => MovementSchema.parse({ ...m, ...stamp }));
  const all = [...opening, ...extra];
  const ts = seed.map((s) => TransferSchema.parse({ ...s, ...stamp }));

  it("posting each seeded transfer or move, in order, after the opening stock never goes below zero", () => {
    const groups: Movement[][] = [];
    for (const m of extra) {
      const last = groups.at(-1);
      if (last && last[0].refId === m.refId) last.push(m);
      else groups.push([m]);
    }
    let book = opening;
    for (const g of groups) {
      expect(validateMovementBatch(book, g), g[0].refId).toEqual([]);
      book = [...book, ...g];
    }
    expect(balances(all).filter((r) => r.negative || r.qty < 0)).toEqual([]);
  });

  it("every transfer movement points at a seeded transfer, and the requested one has none", () => {
    const ids = new Set(ts.map((t) => t.id));
    for (const m of extra.filter((x) => x.refType === "transfer")) expect(ids.has(m.refId!), m.refId).toBe(true);
    expect(extra.some((m) => m.refId === "tr-seed-4")).toBe(false);
  });

  it("each step's ledger matches the transfer: out = picked at the source, on-the-way = picked - received - resolved", () => {
    for (const t of ts.filter((x) => x.status !== "requested")) {
      const mine = extra.filter((m) => m.refId === t.id);
      for (const l of t.lines) {
        const sent = -onHand(mine.filter((m) => m.kind === "transfer-out"), { skuId: l.skuId, locationId: t.fromLocationId });
        expect(sent, `${t.number} ${l.skuId} out`).toBe(l.pickedQty);
        const onWay = onHand(mine, { skuId: l.skuId, locationId: t.toLocationId, state: "on-the-way" });
        const expected = t.status === "dispatched" ? l.pickedQty : t.status === "received-short" ? missingQty(l) : 0;
        expect(onWay, `${t.number} ${l.skuId} on-the-way`).toBe(expected);
      }
    }
  });

  it("the closed transfer's resolution accounts for every missing piece, line by line, all found", () => {
    const closed = ts.find((t) => t.status === "closed")!;
    for (const l of closed.lines) {
      const r = closed.resolution!.lines.find((x) => x.skuId === l.skuId)!;
      expect(r.found + r.claimed + r.writtenOff).toBe(missingQty(l));
    }
    for (const r of closed.resolution!.lines) expect([r.claimed, r.writtenOff]).toEqual([0, 0]);
    expect(extra.filter((m) => m.refId === closed.id && m.kind === "adjustment")).toEqual([]);
    for (const l of closed.lines) expect(onHand(extra.filter((m) => m.refId === closed.id), { skuId: l.skuId, locationId: closed.toLocationId, state: "ready" })).toBe(l.pickedQty);
  });

  it("TR-000002 is short by 3 at Bandra; TR-000003 goes to Hyderabad Jubilee; numbers are 1..4", () => {
    expect(ts.map((t) => t.number)).toEqual(["TR-000001", "TR-000002", "TR-000003", "TR-000004"]);
    expect(ts[1]).toMatchObject({ toLocationId: BA, status: "received-short" });
    expect(ts[1].lines.reduce((s, l) => s + missingQty(l), 0)).toBe(3);
    expect(ts[2]).toMatchObject({ toLocationId: JU, status: "dispatched" });
    expect(ts[3].status).toBe("requested");
  });
});

describe("TransferDetail edges", () => {
  const M = "sku-pace-tee-charcoal-m";
  const L = "sku-pace-tee-charcoal-l";
  /** Picks tr-seed-4 in full from the screen and waits for it. */
  const pickInFull = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }));
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("picked"));
  };

  it("a multi-line dispatch where one line's reservation falls short is refused whole: nothing written, still picked", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await pickInFull();
    const t = (await transferRepo.get("tr-seed-4"))!;
    await transferRepo.update("tr-seed-4", { lines: t.lines.map((l) => (l.skuId === L ? { ...l, qty: 11, pickedQty: 11 } : l)) });
    const before = (await ledger()).length;
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The picked pieces of Pace Tee · Charcoal · L are not all held for this transfer.");
    expect(await status("tr-seed-4")).toBe("picked");
    expect((await ledger()).length).toBe(before);
    expect(await qty(M, BH, "reserved")).toBe(15);
    expect(await qty(M, BA, "on-the-way")).toBe(0);
  });

  it("a pick less than requested, with 0 on one line: reasons asked per short line; dispatch sends only what was picked; balances at each step", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    const whM = await qty(M, BH);
    const whL = await qty(L, BH);
    const baM = await qty(M, BA);
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · M"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · L"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Why fewer Pace Tee · Charcoal · M/), { target: { value: "Bin was empty" } });
    fireEvent.change(screen.getByLabelText(/Why fewer Pace Tee · Charcoal · L/), { target: { value: " Not found " } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("picked"));
    expect((await transferRepo.get("tr-seed-4"))!.lines.map((l) => [l.qty, l.pickedQty, l.shortReason])).toEqual([[15, 5, "Bin was empty"], [10, 0, "Not found"]]);
    expect(await qty(M, BH)).toBe(whM - 5);
    expect(await qty(M, BH, "reserved")).toBe(5);
    expect(await qty(L, BH, "reserved")).toBe(0);

    fireEvent.click(await screen.findByRole("button", { name: "Dispatch" }));
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("dispatched"));
    expect(await qty(M, BH)).toBe(whM - 5);
    expect(await qty(M, BH, "reserved")).toBe(0);
    expect(await qty(L, BH)).toBe(whL);
    expect(await qty(M, BA, "on-the-way")).toBe(5);
    expect(await qty(L, BA, "on-the-way")).toBe(0);
    expect(await qty(M, BA)).toBe(baM);
    expect(balances(await ledger()).filter((r) => r.negative)).toEqual([]);
  });

  it("a pick of 0 on every line is refused and the transfer stays requested", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    fireEvent.change(screen.getByLabelText(/Pace Tee · Charcoal · M/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Pace Tee · Charcoal · L/), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was picked. Cancel the transfer instead.");
    expect(await status("tr-seed-4")).toBe("requested");
  });

  it("a double click on Dispatch writes the movements once", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await pickInFull();
    const btn = await screen.findByRole("button", { name: "Dispatch" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("dispatched"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Dispatch" })).not.toBeInTheDocument());
    const ins = (await ledger()).filter((m) => m.refId === "tr-seed-4" && m.kind === "transfer-in");
    expect(ins).toHaveLength(2);
    expect(await qty(M, BA, "on-the-way")).toBe(15);
    expect(await qty(M, BH, "reserved")).toBe(0);
  });

  it("a double click on Pick reserves once", async () => {
    const ready = await qty(M, BH);
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    const btn = await screen.findByRole("button", { name: "Pick" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("picked"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Pick" })).not.toBeInTheDocument());
    expect(await qty(M, BH, "reserved")).toBe(15);
    expect(await qty(L, BH, "reserved")).toBe(10);
    expect(await qty(M, BH)).toBe(ready - 15);
    expect((await transferRepo.get("tr-seed-4"))!.history.filter((h) => /picked/.test(h.text))).toHaveLength(1);
  });

  it("a double click on Cancel after a pick releases once: ready is back, nothing stays reserved, nothing negative", async () => {
    const ready = await qty(M, BH);
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await pickInFull();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the transfer" }));
    const confirm = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel the transfer" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("cancelled"));
    await waitFor(async () => expect(await qty(M, BH)).toBe(ready));
    expect(await qty(M, BH, "reserved")).toBe(0);
    expect(await qty(L, BH, "reserved")).toBe(0);
    expect(balances(await ledger()).filter((r) => r.negative)).toEqual([]);
    expect((await ledger()).filter((m) => m.refId === "tr-seed-4" && m.state === "ready" && m.qty > 0)).toHaveLength(2);
  });

  it("cancelling before a pick writes no movement", async () => {
    const before = (await ledger()).length;
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the transfer" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel the transfer" }));
    await waitFor(async () => expect(await status("tr-seed-4")).toBe("cancelled"));
    expect((await ledger()).length).toBe(before);
  });

  it("a reason field shows only for a line counted below the asked qty, and goes when the count is back", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    expect(screen.queryByLabelText(/Why fewer/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · M"), { target: { value: "14" } });
    expect(screen.getByLabelText(/Why fewer Pace Tee · Charcoal · M/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Why fewer Pace Tee · Charcoal · L/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · M"), { target: { value: "15" } });
    expect(screen.queryByLabelText(/Why fewer/)).not.toBeInTheDocument();
  });

  it("a whitespace reason is refused: still requested, nothing written", async () => {
    const before = (await ledger()).length;
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · M"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/Why fewer Pace Tee · Charcoal · M/), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Say why fewer than 15 pieces of Pace Tee · Charcoal · M were picked.");
    expect(await status("tr-seed-4")).toBe("requested");
    expect((await ledger()).length).toBe(before);
  });

  it("a count above the asked qty is refused by the item's name, with no code on the page's alert (E38.10)", async () => {
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.change(await screen.findByLabelText("Pace Tee · Charcoal · M"), { target: { value: "16" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Pick between 0 and 15 pieces of Pace Tee · Charcoal · M.");
    expect(alert.textContent).not.toContain("sku-");
    expect(await status("tr-seed-4")).toBe("requested");
  });

  it("two items of different styles: the sentence names the one that is short, not the other (E38.10)", async () => {
    await transferRepo.update("tr-seed-4", { lines: [{ skuId: M, qty: 5 }, { skuId: "sku-flex-jogger-charcoal-l", qty: 4 }] });
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.change(await screen.findByLabelText("Flex Jogger · Charcoal · L"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Say why fewer than 4 pieces of Flex Jogger · Charcoal · L were picked.");
    expect(alert.textContent).not.toMatch(/sku-|Pace Tee/);
  });

  it("an item whose style no longer exists still gives a whole sentence, with its code (E38.10)", async () => {
    await styleRepo.remove("sty-pace-tee");
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    fireEvent.change(await screen.findByLabelText(M), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Say why fewer than 15 pieces of ${M} were picked.`);
    expect(await status("tr-seed-4")).toBe("requested");
  });

  it("a count above the ready stock is never recorded as a smaller pick", async () => {
    const ready = await qty(L, BH);
    await transferRepo.update("tr-seed-4", { lines: [{ skuId: M, qty: 15 }, { skuId: L, qty: ready + 50 }] });
    renderAs(<TransferDetail id="tr-seed-4" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    fireEvent.change(screen.getByLabelText("Pace Tee · Charcoal · L"), { target: { value: String(ready + 10) } });
    fireEvent.change(screen.getByLabelText(/Why fewer Pace Tee · Charcoal · L/), { target: { value: "Rest not in stock" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    await waitFor(async () => expect((await status("tr-seed-4")) === "picked" || screen.queryByRole("alert") !== null).toBe(true));
    const t = (await transferRepo.get("tr-seed-4"))!;
    // The picker counted ready + 10; the record must not say otherwise.
    expect(t.status === "picked" ? t.lines[1].pickedQty : ready + 10).toBe(ready + 10);
  });

  it("seeded closed, short and dispatched transfers still display with their picked counts and no Pick", async () => {
    expect(seed.some((t) => t.status === "picked")).toBe(false);
    for (const t of seed.filter((x) => x.status !== "requested")) {
      const { unmount } = renderAs(<TransferDetail id={t.id} />, "usr-rajesh");
      await screen.findByRole("heading", { level: 1, name: t.number });
      expect(screen.queryByRole("button", { name: "Pick" }), t.number).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Why fewer/), t.number).not.toBeInTheDocument();
      expect(screen.getAllByRole("row").length, t.number).toBeGreaterThan(t.lines.length);
      unmount();
    }
  });

  it("receiving 0 of everything is received short by all 22 and writes no movement", async () => {
    const before = (await ledger()).length;
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "TR-000003" });
    for (const label of [/Flex Jogger · Sage · M/, /Flex Jogger · Sage · L/, /Flex Jogger · Charcoal · L/]) fireEvent.change(screen.getByLabelText(label), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Receive" }));
    await waitFor(async () => expect(await status("tr-seed-3")).toBe("received-short"));
    expect((await ledger()).length).toBe(before);
    expect(onHand(await ledger(), { locationId: JU, state: "on-the-way" })).toBe(22);
    expect(await qty("sku-flex-jogger-sage-m", JU)).toBe(2);
  });

  it("receiving exactly what was picked is 'received': on-the-way empties into ready, no Resolve button", async () => {
    const readyBefore = await qty("sku-flex-jogger-charcoal-l", JU);
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-rajesh");
    fireEvent.click(await screen.findByRole("button", { name: "Receive" }));
    await waitFor(async () => expect(await status("tr-seed-3")).toBe("received"));
    expect(onHand(await ledger(), { locationId: JU, state: "on-the-way" })).toBe(0);
    expect(await qty("sku-flex-jogger-charcoal-l", JU)).toBe(readyBefore + 10);
    expect(await qty("sku-flex-jogger-sage-m", JU)).toBe(2 + 6);
    expect(screen.queryByRole("button", { name: "Resolve the difference" })).not.toBeInTheDocument();
  });

  it("a dispatched transfer offers no Cancel to anyone", async () => {
    for (const u of ["usr-sujith", "usr-rajesh", "usr-aditi"]) {
      const { unmount } = renderAs(<TransferDetail id="tr-seed-3" />, u);
      await screen.findByRole("heading", { level: 1, name: "TR-000003" });
      expect(screen.queryByRole("button", { name: "Cancel the transfer" }), u).not.toBeInTheDocument();
      unmount();
    }
  });

  it.each([
    ["usr-anil", "auditor"],
    ["usr-kabir", "designer"],
  ])("%s (%s) gets no action button on any transfer", async (u) => {
    for (const t of seed) {
      const { unmount } = renderAs(<TransferDetail id={t.id} />, u);
      await screen.findByRole("heading", { level: 1, name: t.number });
      for (const a of ACTIONS) expect(screen.queryByRole("button", { name: a }), `${t.number} ${a}`).not.toBeInTheDocument();
      unmount();
    }
  });

  it("a store user at another store cannot resolve or receive there", async () => {
    await transferRepo.update("tr-seed-2", { toLocationId: JU });
    const { unmount } = renderAs(<TransferDetail id="tr-seed-2" />, "usr-priya");
    await screen.findByRole("heading", { level: 1, name: "TR-000002" });
    expect(screen.queryByRole("button", { name: "Resolve the difference" })).not.toBeInTheDocument();
    unmount();
    renderAs(<TransferDetail id="tr-seed-3" />, "usr-priya");
    await screen.findByRole("heading", { level: 1, name: "TR-000003" });
    expect(screen.queryByRole("button", { name: "Receive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dispatch" })).not.toBeInTheDocument();
  });

  it("the sheet lists only short lines; over-accounting shows 'N of M' above M and stays disabled", async () => {
    renderAs(<TransferDetail id="tr-seed-2" />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: "Resolve the difference" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getAllByLabelText("Found")).toHaveLength(1);
    fireEvent.change(within(sheet).getByLabelText("Found"), { target: { value: "4" } });
    expect(within(sheet).getByText("4 of 3 pieces accounted for")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Resolve the difference" })).toBeDisabled();
  });

  it("a write-off with a whitespace reason keeps the sheet disabled and writes nothing", async () => {
    const before = (await ledger()).length;
    renderAs(<TransferDetail id="tr-seed-2" />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: "Resolve the difference" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Write off"), { target: { value: "3" } });
    fireEvent.change(within(sheet).getByLabelText("Reason for the write-off"), { target: { value: "   " } });
    expect(within(sheet).getByText("3 of 3 pieces accounted for")).toBeInTheDocument();
    const confirm = within(sheet).getByRole("button", { name: "Resolve the difference" });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(await status("tr-seed-2")).toBe("received-short");
    expect((await ledger()).length).toBe(before);
  });

  it("found only closes it, moves the found pieces to ready, and a second resolve is not offered", async () => {
    const ready = await qty("sku-shift-hoodie-bone-m", BA);
    renderAs(<TransferDetail id="tr-seed-2" />, "usr-priya");
    fireEvent.click(await screen.findByRole("button", { name: "Resolve the difference" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Found"), { target: { value: "3" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Resolve the difference" }));
    await waitFor(async () => expect(await status("tr-seed-2")).toBe("closed"));
    expect(await qty("sku-shift-hoodie-bone-m", BA)).toBe(ready + 3);
    expect(await qty("sku-shift-hoodie-bone-m", BA, "on-the-way")).toBe(0);
    expect((await ledger()).filter((m) => m.refId === "tr-seed-2" && m.kind === "adjustment")).toEqual([]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Resolve the difference" })).not.toBeInTheDocument());
  });
});

describe("TransferForm ?sku= edges", () => {
  it("an unknown SKU does not crash the form and never becomes a transfer line", async () => {
    search = "sku=sku-does-not-exist";
    renderAs(<TransferForm />, "usr-priya");
    expect(await screen.findByRole("heading", { level: 1, name: "New transfer" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    await new Promise((r) => setTimeout(r, 50));
    const items = (await transferRepo.list({ pageSize: 100 })).items;
    expect(items.some((t) => t.lines.some((l) => l.skuId === "sku-does-not-exist"))).toBe(false);
  });

  it("an empty ?sku= starts with no SKU chosen", async () => {
    search = "sku=";
    renderAs(<TransferForm />, "usr-priya");
    await screen.findByRole("heading", { level: 1, name: "New transfer" });
    expect(screen.queryByText(/Available to send from/)).not.toBeInTheDocument();
  });

  it("choosing the same place for from and to is refused with a sentence", async () => {
    search = "sku=sku-pace-tee-ember-m";
    renderAs(<TransferForm />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1, name: "New transfer" });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "To" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Bhiwandi warehouse" }));
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("It has to go to a different place.");
    const items = (await transferRepo.list({ pageSize: 100 })).items;
    const byNumber = Object.fromEntries(items.map((t) => [t.number, t.status]));
    expect(byNumber).toEqual({
      "TR-000001": "closed",
      "TR-000002": "received-short",
      "TR-000003": "dispatched",
      "TR-000004": "requested",
      "TR-000005": "requested",
      "TR-000006": "requested",
      "TR-000007": "requested",
      "TR-000008": "requested",
    });
  });
});

type Person = { id: string; name: string; role: UserRole; locationId?: string };

describe("transfer-short attention edges", () => {
  const ts = seed.map((s) => TransferSchema.parse({ ...s, ...stamp })) as Transfer[];
  const founder: Person = { id: "usr-sujith", name: "Sujith", role: "founder" };
  const data = (users: Person[], transfers: Transfer[] = ts) => ({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "", materialName: () => "", transfers });
  const item = (users: Person[], user: Person = founder, transfers?: Transfer[]) => buildAttention(data(users, transfers), user, "2026-12-10").find((i) => i.kind === "transfer-short");

  it("no store manager at the destination: the first warehouse user, not a store manager elsewhere", () => {
    const users: Person[] = [founder, { id: "s-other", name: "Other", role: "store", locationId: JU }, { id: "w1", name: "W1", role: "warehouse" }, { id: "w2", name: "W2", role: "warehouse" }];
    expect(item(users)?.ownerId).toBe("w1");
  });

  it("a store user with no locationId is not taken as the destination's manager", () => {
    const users: Person[] = [founder, { id: "s-none", name: "None", role: "store" }, { id: "w1", name: "W1", role: "warehouse" }];
    expect(item(users)?.ownerId).toBe("w1");
  });

  it("the deadline is received + 2 days, across a month and year end", () => {
    const late = ts.map((t) => (t.status === "received-short" ? { ...t, receivedAt: "2026-12-31T10:00:00.000Z" } : t));
    expect(item([founder], founder, late)?.dueAt).toBe("2027-01-02");
  });

  it("the title counts every missing piece over all lines, decimals included", () => {
    const t = { ...ts[1], lines: [{ skuId: "a", qty: 5, pickedQty: 5, receivedQty: 4.5 }, { skuId: "b", qty: 2, pickedQty: 2, receivedQty: 0 }] };
    expect(item([founder], founder, [t])?.title).toBe("Transfer TR-000002 received 2.5 short: resolve the difference");
  });

  it("'Resolve the difference' for the warehouse; 'Open the transfer' for a store elsewhere and the auditor", () => {
    const users: Person[] = [founder];
    const label = (u: Person) => item(users, u)?.actions[0].label;
    expect(label({ id: "w", name: "W", role: "warehouse" })).toBe("Resolve the difference");
    expect(label({ id: "s", name: "S", role: "store", locationId: JU })).toBe("Open the transfer");
    expect(label({ id: "a", name: "A", role: "auditor" })).toBe("Open the transfer");
    expect(item(users)?.actions[0].href).toBe("/stock/transfers/view?id=tr-seed-2");
  });

  it("no item for received, dispatched, requested, cancelled or closed transfers", () => {
    for (const s of ["received", "dispatched", "requested", "cancelled", "closed"] as const) expect(item([founder], founder, ts.map((t) => ({ ...t, status: s })))).toBeUndefined();
  });

  describe("on the Needs attention screen", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
    });
    afterEach(() => vi.useRealTimers());

    it("the seeded short transfer is owned by the Bandra store manager by name", async () => {
      localStorage.setItem(SESSION_KEY, "usr-sujith");
      render(<NeedsAttention />, { wrapper: AppProviders });
      const link = await screen.findByRole("link", { name: /Transfer TR-000002 received 3 short: resolve the difference/ });
      expect(link).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-2");
      expect(link.textContent).toMatch(/Priya Nair$/);
    });
  });
});
