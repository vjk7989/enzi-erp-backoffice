import { localToday } from "@enzi/domain/dates";
import { balances, MovementSchema } from "@enzi/domain/stock/ledger";
import { TransferSchema } from "@enzi/domain/stock/transfer";
import { combinedPickRows, createBatch } from "@enzi/domain/warehouse/transfer-batch";
import { beforeEach, describe, expect, it } from "vitest";
import locations from "@/src/data/seed/locations.json";
import transfersSeed from "@/src/data/seed/stock/transfers.json";
import users from "@/src/data/seed/users.json";
import requested from "@/src/data/seed/warehouse/transfers-requested.json";
import { ledgerRepo } from "../../stock/ledger/data";
import { transferRepo } from "../../stock/transfers/data";
import { transferBatchRepo } from "./data";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const BH = "loc-bhiwandi";
const STORES = ["loc-store-khan", "loc-store-indira", "loc-store-jubilee", "loc-store-bandra"];

describe("transfer batch repo edges", () => {
  beforeEach(() => localStorage.clear());

  it("is stored under enzi:v1:transfer-batches and starts empty", async () => {
    expect(await transferBatchRepo.list({ pageSize: 100 })).toMatchObject({ total: 0, items: [] });
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Fri", status: "open" } as never);
    const raw = JSON.parse(localStorage.getItem("enzi:v1:transfer-batches") ?? "null");
    expect(JSON.stringify(raw)).toContain("TB-000001");
  });

  it("refuses a batch the schema refuses (bad day, empty transfers, bad number)", async () => {
    const good = { number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" };
    for (const bad of [{ dispatchDay: "Mon" }, { transferIds: [] }, { number: "TB-1" }, { status: "requested" }]) {
      await expect(transferBatchRepo.create({ ...good, ...bad } as never), JSON.stringify(bad)).rejects.toThrow();
    }
    expect((await transferBatchRepo.list()).total).toBe(0);
  });

  it("a batch made from all seeded requested transfers is accepted; the next one over them is refused while it is open", async () => {
    const ts = (await transferRepo.list({ pageSize: 100 })).items;
    const ids = ts.filter((t) => t.status === "requested").map((t) => t.id);
    const first = createBatch({ transferIds: ids, dispatchDay: "Tue" }, ts, []);
    if (!first.ok) throw new Error(first.error);
    const saved = await transferBatchRepo.create(first.batch as never);
    expect(saved).toMatchObject({ number: "TB-000001", status: "open" });
    expect(createBatch({ transferIds: [ids[0]!], dispatchDay: "Fri" }, ts, [saved])).toEqual({ ok: false, error: "A transfer is already in an open batch." });
  });
});

describe("requested transfers seed edges", () => {
  const parsed = requested.map((t) => TransferSchema.parse({ ...t, ...stamp }));
  const all = [...transfersSeed, ...requested];

  it("every row parses and is requested", () => {
    expect(parsed).toHaveLength(4);
    expect(parsed.every((t) => t.status === "requested")).toBe(true);
  });

  it("numbers continue the series TR-000005..TR-000008; ids and numbers are unique across the merged seed", () => {
    expect(parsed.map((t) => t.number)).toEqual(["TR-000005", "TR-000006", "TR-000007", "TR-000008"]);
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    expect(new Set(all.map((t) => t.number)).size).toBe(all.length);
    const maxOld = Math.max(...transfersSeed.map((t) => Number(t.number.slice(3))));
    expect(Number(parsed[0]!.number.slice(3))).toBe(maxOld + 1);
  });

  it("Bhiwandi → Khan, Indira, Jubilee, Bandra, one each, all known places, owner co-in", () => {
    expect(parsed.map((t) => t.toLocationId)).toEqual(STORES);
    const known = new Set(locations.map((l) => l.id));
    for (const t of parsed) {
      expect(t.fromLocationId).toBe(BH);
      expect(known.has(t.toLocationId), t.toLocationId).toBe(true);
      expect(t.ownerId).toBe("co-in");
    }
  });

  it("each line is a positive whole number and no SKU repeats within a transfer", () => {
    for (const t of parsed) {
      for (const l of t.lines) expect(Number.isInteger(l.qty) && l.qty > 0, `${t.number} ${l.skuId}`).toBe(true);
      expect(new Set(t.lines.map((l) => l.skuId)).size, t.number).toBe(t.lines.length);
    }
  });

  it("requested on 2026-12-10 or 2026-12-11 (local), never after today, in number order", () => {
    const days = parsed.map((t) => localToday(new Date(t.requestedAt)));
    for (const d of days) expect(["2026-12-10", "2026-12-11"]).toContain(d);
    for (const d of days) expect(d <= localToday()).toBe(true);
    const times = parsed.map((t) => Date.parse(t.requestedAt));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const t of parsed) expect(t.history[0]?.at).toBe(t.requestedAt);
  });

  it("requesters are active users and the history names them", () => {
    for (const t of parsed) {
      const u = users.find((x) => x.id === t.requestedBy);
      expect(u, t.requestedBy).toBeDefined();
      expect(u!.status).toBe("active");
      expect(["warehouse", "store", "founder"]).toContain(u!.role);
      if (u!.role === "store") expect((u as { locationId?: string }).locationId).toBe(t.toLocationId);
      expect(t.history[0]!.by).toBe(u!.name);
      expect(t.history[0]!.text).toContain(t.number);
    }
  });

  it("every requested SKU is ready at Bhiwandi for all requested transfers together (no shortfall)", async () => {
    const ledger = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const open = all.filter((t) => t.status === "requested").map((t) => TransferSchema.parse({ ...t, ...stamp }));
    const r = combinedPickRows(open, ledger, BH, "co-in");
    expect(r.unfilled).toEqual([]);
    expect(balances(ledger.map((m) => MovementSchema.parse(m)), { locationId: BH }).filter((b) => b.negative)).toEqual([]);
  });

  it("the merged repo lists 8 transfers and a new one would be TR-000009", async () => {
    localStorage.clear();
    const items = (await transferRepo.list({ pageSize: 100 })).items;
    expect(items).toHaveLength(8);
    expect(items.filter((t) => t.status === "requested").map((t) => t.number).sort()).toEqual(["TR-000004", "TR-000005", "TR-000006", "TR-000007", "TR-000008"]);
  });
});
