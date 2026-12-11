// S4.2.1 edges: the binned putaway seed (plan S4.2.1 AC 2-3; ADR-035 #2-#3) against the real seed ledger.
import { MovementSchema, balances, onHand, sellable, validateMovementBatch, type Movement } from "@enzi/domain/stock/ledger";
import { ORDER_REF } from "@enzi/domain/sales/order";
import { pickList } from "@enzi/domain/sales/shipment";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { describe, expect, it } from "vitest";
import { styleColourOf } from "@/src/modules/warehouse/putaway/data";
import locations from "./locations.json";
import orderSeed from "./selling/order-movements.json";
import posSeed from "./selling/pos-movements.json";
import returnSeed from "./selling/return-movements.json";
import shippedSeed from "./selling/shipped-movements.json";
import openingSeed from "./stock/movements.json";
import historySeed from "./stock/sales-history-movements.json";
import receiptSeed from "./stock/receipt-movements.json";
import transferSeed from "./stock/transfer-movements.json";
import putawaySeed from "./warehouse/putaway-movements.json";

const stamp = { createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:00:00.000Z" };
const parse = (ms: readonly object[]) => ms.map((m) => MovementSchema.parse({ ...m, ...stamp })) as Movement[];
const others = parse([...openingSeed, ...transferSeed, ...receiptSeed, ...orderSeed, ...shippedSeed, ...posSeed, ...returnSeed, ...historySeed]);
const put = parse(putawaySeed);
const all = [...others, ...put];
const BH = "loc-bhiwandi";
const bhiwandi = locations.find((l) => l.id === BH)!;
const binOf = (code?: string) => bhiwandi.bins!.find((b) => b.code === code);
const zoneKind = (code?: string) => bhiwandi.zones!.find((z) => z.code === binOf(code)?.zone)?.kind;
const UNTOUCHED = ["A-01-01", "A-01-02", "A-02-01"];
const into = put.filter((m) => m.qty > 0);
const binKey = (r: { skuId: string; locationId: string; binId?: string; state: string; ownerId: string; lotId?: string | null }) =>
  [r.skuId, r.locationId, r.binId ?? "", r.state, r.ownerId, r.lotId ?? ""].join("|");
/** Balances summed over bins (per SKU × place × state × owner × lot), zero rows dropped, sorted. */
const placeLevel = (ms: readonly Movement[]) => {
  const m = new Map<string, number>();
  for (const r of balances(ms)) {
    const k = binKey({ ...r, binId: undefined });
    m.set(k, (m.get(k) ?? 0) + r.qty);
  }
  return [...m.entries()].filter(([, q]) => Math.abs(q) > 1e-9).map(([k, q]) => [k, Math.round(q * 1000) / 1000] as const).sort((a, b) => a[0].localeCompare(b[0]));
};
const piecesIn = (ledger: readonly Movement[], bin: string) => balances(ledger, { locationId: BH, binId: bin }).reduce((n, r) => n + r.qty, 0);

describe("putaway seed: shape and dates", () => {
  it("every row parses and ids are unique across all seeds", () => {
    expect(put.length).toBeGreaterThan(0);
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
  });

  it("is 60 pairs: one refId per pair, out of no bin into one bin, same SKU/state/owner/lot/time, net zero", () => {
    const pairs = new Map<string, Movement[]>();
    for (const m of put) pairs.set(m.refId ?? "", [...(pairs.get(m.refId ?? "") ?? []), m]);
    expect(pairs.size).toBe(60);
    for (const [ref, p] of pairs) {
      expect(p, ref).toHaveLength(2);
      const [out, inn] = [...p].sort((a, b) => a.qty - b.qty);
      expect([out.binId, typeof inn.binId], ref).toEqual([undefined, "string"]);
      expect(out.qty + inn.qty, ref).toBe(0);
      expect(Number.isInteger(inn.qty) && inn.qty > 0, ref).toBe(true);
      expect([out.skuId, out.state, out.ownerId, out.lotId, out.at, out.kind, out.locationId], ref).toEqual([inn.skuId, inn.state, inn.ownerId, inn.lotId, inn.at, "bin-move", BH]);
    }
  });

  it("is dated after every other seed movement, inside 2026-12-11T01:00-01:59Z, and not after today in local time", () => {
    const lastOther = others.map((m) => m.at).sort().at(-1)!;
    const today = new Date(2026, 11, 11, 23, 59, 59, 999).getTime(); // end of 2026-12-11, local time
    for (const m of put) {
      expect(m.at > lastOther, m.id).toBe(true);
      expect(m.at >= "2026-12-11T01:00:00.000Z" && m.at <= "2026-12-11T01:59:59.999Z", m.at).toBe(true);
      expect(new Date(m.at).getTime() <= today, m.at).toBe(true);
      expect(new Date(m.at).getTime() <= Date.now(), `${m.at} is in the future`).toBe(true);
    }
  });
});

describe("putaway seed: ledger stays valid", () => {
  it("passes the batch check on top of the other seeds and leaves no negative balance", () => {
    expect(validateMovementBatch(others, put)).toEqual([]);
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("replays in real date order with no balance going below zero at any moment", () => {
    const sorted = all.map((m, i) => [m, i] as const).sort((a, b) => a[0].at.localeCompare(b[0].at) || a[1] - b[1]);
    const running = new Map<string, number>();
    const bad: string[] = [];
    for (let i = 0; i < sorted.length; ) {
      const at = sorted[i][0].at;
      const touched = new Set<string>();
      for (; i < sorted.length && sorted[i][0].at === at; i++) {
        const m = sorted[i][0];
        const k = binKey(m);
        running.set(k, (running.get(k) ?? 0) + m.qty);
        touched.add(k);
      }
      for (const k of touched) if ((running.get(k) ?? 0) < -1e-9) bad.push(`${at} ${k} ${running.get(k)}`);
    }
    // Only the putaway seed is under test here; any earlier problem would be a different seed's.
    const putKeys = new Set(put.map(binKey));
    expect(bad.filter((b) => putKeys.has(b.split(" ")[1]))).toEqual([]);
  });
});

describe("putaway seed: where the pieces go", () => {
  it("every to-bin is a real Bhiwandi bin; ready goes to a storage zone, held/rejected to the returns zone", () => {
    for (const m of into) {
      expect(binOf(m.binId), m.binId).toBeDefined();
      expect(["ready", "held", "rejected"], m.id).toContain(m.state);
      expect(zoneKind(m.binId), `${m.id} ${m.state} -> ${m.binId}`).toBe(m.state === "ready" ? "storage" : "returns");
    }
    expect(into.some((m) => m.state === "ready" && zoneKind(m.binId) === "storage")).toBe(true);
    expect(into.some((m) => m.state !== "ready" && zoneKind(m.binId) === "returns")).toBe(true);
  });

  it("never writes into A-01-01, A-01-02 or A-02-01, and those bins keep exactly what they held", () => {
    for (const m of put) expect(UNTOUCHED, m.id).not.toContain(m.binId);
    for (const b of UNTOUCHED) {
      expect(piecesIn(others, b), b).toBeGreaterThan(0);
      expect(balances(all, { locationId: BH, binId: b })).toEqual(balances(others, { locationId: BH, binId: b }));
    }
  });

  it("the seed only fills bins that were empty before it", () => {
    for (const b of new Set(into.map((m) => m.binId!))) expect(piecesIn(others, b), b).toBe(0);
  });

  it("each bin the seed fills holds one style-colour only and at most 70 pieces", () => {
    for (const b of new Set(into.map((m) => m.binId!))) {
      const rows = balances(all, { locationId: BH, binId: b }).filter((r) => r.qty > 0);
      expect(new Set(rows.map((r) => styleColourOf(r.skuId))).size, b).toBe(1);
      expect(styleColourOf(rows[0].skuId), b).toBeDefined();
      expect(rows.reduce((n, r) => n + r.qty, 0), b).toBeLessThanOrEqual(70);
    }
  });

  it("a style-colour only spills into a second bin of a zone kind once the first holds 70", () => {
    const byGroup = new Map<string, Map<string, number>>();
    for (const m of into) {
      const g = `${styleColourOf(m.skuId)}|${zoneKind(m.binId)}`;
      const bins = byGroup.get(g) ?? new Map<string, number>();
      bins.set(m.binId!, (bins.get(m.binId!) ?? 0) + m.qty);
      byGroup.set(g, bins);
    }
    for (const [g, bins] of byGroup) {
      const full = [...bins.values()].filter((q) => q === 70).length;
      expect(full, `${g}: ${JSON.stringify([...bins])}`).toBeGreaterThanOrEqual(bins.size - 1);
    }
  });

  it("no reserved, awaiting-inspection, on-the-way or rework stock is moved, and those balances are identical bin by bin", () => {
    for (const m of put) expect(["reserved", "awaiting-inspection", "on-the-way", "rework"], m.id).not.toContain(m.state);
    for (const state of ["reserved", "awaiting-inspection", "on-the-way"] as const) {
      const rows = (ms: readonly Movement[]) => balances(ms, { state }).map((r) => `${binKey(r)}=${r.qty}`).sort();
      expect(rows(all), state).toEqual(rows(others));
    }
  });

  it("only co-in stock is moved, with no lots", () => {
    for (const m of put) expect([m.ownerId, m.lotId], m.id).toEqual(["co-in", undefined]);
  });
});

describe("putaway seed: what is left in the receiving area", () => {
  const queue = putawayQueue(all, BH);

  it("leaves exactly 134 ready pieces in 5 SKU rows unbinned, and no held, rejected or rework", () => {
    expect(queue.map((r) => r.state)).toEqual(Array(5).fill("ready"));
    expect(queue.reduce((n, r) => n + r.qty, 0)).toBe(134);
    expect(new Set(queue.map((r) => r.skuId)).size).toBe(5);
  });

  it("the left 134 is within the plan's 100-150 band and most Bhiwandi ready stock is binned", () => {
    const left = queue.reduce((n, r) => n + r.qty, 0);
    expect(left).toBeGreaterThanOrEqual(100);
    expect(left).toBeLessThanOrEqual(150);
    const binned = balances(all, { locationId: BH, state: "ready" }).filter((r) => r.binId).reduce((n, r) => n + r.qty, 0);
    expect(binned).toBeGreaterThan(left);
  });

  it("every unbinned row is something the seed could have binned (positive, whole, readable style-colour)", () => {
    for (const r of queue) {
      expect(Number.isInteger(r.qty) && r.qty > 0, r.skuId).toBe(true);
      expect(styleColourOf(r.skuId), r.skuId).toBeDefined();
    }
  });
});

describe("putaway seed: stock views and order reservations", () => {
  it("place-level balances are unchanged by the seed; only bins differ", () => {
    expect(placeLevel(all)).toEqual(placeLevel(others));
  });

  it("on hand and sellable (store and online) per SKU at every place are unchanged", () => {
    const pairs = new Set(others.map((m) => `${m.skuId}|${m.locationId}`));
    for (const p of pairs) {
      const [skuId, locationId] = p.split("|");
      for (const state of ["ready", "reserved", "held", "rejected", "awaiting-inspection", "on-the-way"] as const) {
        expect(onHand(all, { skuId, locationId, state }), `${p} ${state}`).toBe(onHand(others, { skuId, locationId, state }));
      }
      for (const channel of ["store", "online"] as const) {
        expect(sellable(all, skuId, locationId, { channel }), `${p} ${channel}`).toBe(sellable(others, skuId, locationId, { channel }));
      }
    }
  });

  it("every open order reservation is still pickable and picks the same rows", () => {
    const reserved = new Map<string, Map<string, number>>();
    for (const m of others.filter((x) => x.refType === ORDER_REF && x.state === "reserved")) {
      const lines = reserved.get(m.refId ?? "") ?? new Map<string, number>();
      lines.set(m.skuId, (lines.get(m.skuId) ?? 0) + m.qty);
      reserved.set(m.refId ?? "", lines);
    }
    let checked = 0;
    for (const [id, lines] of reserved) {
      const want = [...lines].filter(([, q]) => q > 0).map(([skuId, qty]) => ({ skuId, qty }));
      if (want.length === 0) continue;
      checked++;
      const before = pickList({ id }, want as never, others);
      const after = pickList({ id }, want as never, all);
      expect(before, id).not.toBeNull();
      expect(after, id).toEqual(before);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
