import { ValidationError } from "@enzi/domain";
import { reverse, stateChange, transferOut, type NewMovement } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { ledgerRepo } from "./data";

const AT = "2026-12-10T09:00:00.000Z";
const mv = (over: Partial<NewMovement> = {}): NewMovement => ({
  at: AT, skuId: "sku-edge", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 5, kind: "receipt", by: "tester", ...over,
});
const out = (qty: number, skuId = "sku-edge") =>
  transferOut({ skuId, locationId: "loc-bhiwandi", ownerId: "co-in", qty, at: AT, by: "t", refId: "r" });
const everything = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const count = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).total;

beforeEach(() => resetAll());

describe("ledger repository: atomic batches", () => {
  it("writes nothing when the LAST movement fails the schema, not even the earlier valid ones", async () => {
    const before = await everything();
    await expect(ledgerRepo.append([mv({ skuId: "sku-a1" }), mv({ skuId: "sku-a2" }), mv({ by: "" })])).rejects.toBeInstanceOf(ValidationError);
    expect(await everything()).toEqual(before);
  });

  it("reports schema errors keyed by batch index and field", async () => {
    const err = await ledgerRepo.append([mv(), mv({ qty: Number.NaN, by: "" })]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    const keys = Object.keys((err as ValidationError).fieldErrors);
    expect(keys).toContain("1.qty");
    expect(keys).toContain("1.by");
    expect(keys.some((k) => k.startsWith("0."))).toBe(false);
  });

  it("writes nothing when a later movement overspends stock the earlier ones did not touch", async () => {
    const before = await count();
    await expect(ledgerRepo.append([mv({ skuId: "sku-b1", qty: 9 }), mv({ skuId: "sku-b2", qty: 9 }), out(1, "sku-b3")])).rejects.toBeInstanceOf(ValidationError);
    expect(await count()).toBe(before);
    expect((await everything()).some((m) => ["sku-b1", "sku-b2", "sku-b3"].includes(m.skuId))).toBe(false);
  });

  it("rejects an unknown kind or state", async () => {
    await expect(ledgerRepo.append([mv({ kind: "teleport" as never })])).rejects.toBeInstanceOf(ValidationError);
    await expect(ledgerRepo.append([mv({ state: "lost" as never })])).rejects.toBeInstanceOf(ValidationError);
  });

  it("an empty batch writes nothing and returns []", async () => {
    const before = await count();
    await expect(ledgerRepo.append([])).resolves.toEqual([]);
    expect(await count()).toBe(before);
  });

  it("accepts a paired state change that uses all the stock", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-sc", qty: 3 })]);
    const legs = stateChange({ skuId: "sku-sc", locationId: "loc-bhiwandi", ownerId: "co-in", at: AT, by: "t", refId: "so-1", from: "ready", to: "reserved", qty: 3 });
    const written = await ledgerRepo.append(legs);
    expect(written.map((m) => [m.state, m.qty, m.refId, m.at])).toEqual([["ready", -3, "so-1", AT], ["reserved", 3, "so-1", AT]]);
  });

  it("a reversal of a written movement is appended and points at it", async () => {
    const [orig] = await ledgerRepo.append([mv({ skuId: "sku-rv", qty: 4 })]);
    const [r] = await ledgerRepo.append([reverse(orig, "auditor", "typo", AT)]);
    expect(r).toMatchObject({ kind: "reversal", qty: -4, refId: orig.id });
    expect(await ledgerRepo.get(orig.id)).toEqual(orig); // original untouched
  });
});

describe("ledger repository: concurrency", () => {
  it("of two concurrent batches that together overspend, only one succeeds", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-c", qty: 5 })]);
    const r = await Promise.allSettled([ledgerRepo.append([out(3, "sku-c")]), ledgerRepo.append([out(3, "sku-c")])]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const left = (await everything()).filter((m) => m.skuId === "sku-c").reduce((s, m) => s + m.qty, 0);
    expect(left).toBe(2);
  });

  it("of five concurrent batches of 3 against 5 in stock, exactly one succeeds and nothing goes negative", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-c5", qty: 5 })]);
    const r = await Promise.allSettled(Array.from({ length: 5 }, () => ledgerRepo.append([out(3, "sku-c5")])));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of r) if (x.status === "rejected") expect(x.reason).toBeInstanceOf(ValidationError);
  });

  it("a rejected batch does not block the queue for the next one", async () => {
    await expect(ledgerRepo.append([out(1, "sku-q")])).rejects.toBeInstanceOf(ValidationError);
    await expect(ledgerRepo.append([mv({ skuId: "sku-q", qty: 1 })])).resolves.toHaveLength(1);
  });

  it("concurrent non-conflicting batches all succeed, in call order", async () => {
    const r = await Promise.all([1, 2, 3].map((i) => ledgerRepo.append([mv({ skuId: `sku-o${i}`, qty: i })])));
    expect(r.flat().map((m) => m.skuId)).toEqual(["sku-o1", "sku-o2", "sku-o3"]);
    const tail = (await everything()).slice(-3).map((m) => m.skuId);
    expect(tail).toEqual(["sku-o1", "sku-o2", "sku-o3"]);
  });
});

describe("ledger repository: append-only surface", () => {
  it("has no update or remove, not even via the prototype", () => {
    for (const name of ["update", "remove", "delete", "create", "set", "clear"]) {
      expect(name in ledgerRepo).toBe(false);
    }
  });

  it("returned movements are not live handles into the store", async () => {
    const [m] = await ledgerRepo.append([mv({ skuId: "sku-live", qty: 2 })]);
    (m as { qty: number }).qty = 999;
    expect((await ledgerRepo.get(m.id))?.qty).toBe(2);
  });
});

describe("ledger repository: ids, order, paging", () => {
  it("ids are unique across the seed and many appends", async () => {
    for (let i = 0; i < 5; i++) await ledgerRepo.append(Array.from({ length: 10 }, () => mv({ skuId: "sku-id", qty: 1 })));
    const ids = (await everything()).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps append order inside a batch and across batches", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-o-a" }), mv({ skuId: "sku-o-b" }), mv({ skuId: "sku-o-c" })]);
    await ledgerRepo.append([mv({ skuId: "sku-o-d" })]);
    expect((await everything()).slice(-4).map((m) => m.skuId)).toEqual(["sku-o-a", "sku-o-b", "sku-o-c", "sku-o-d"]);
  });

  it("list pages: page 2 follows page 1, past the end is empty, page 0 is empty", async () => {
    const total = await count();
    const p1 = await ledgerRepo.list({ page: 1, pageSize: 10 });
    const p2 = await ledgerRepo.list({ page: 2, pageSize: 10 });
    expect(p1.items).toHaveLength(10);
    expect(p2.items).toHaveLength(10);
    expect(p1.total).toBe(total);
    expect(new Set([...p1.items, ...p2.items].map((m) => m.id)).size).toBe(20);
    const all = await everything();
    expect(p2.items.map((m) => m.id)).toEqual(all.slice(10, 20).map((m) => m.id));
    const last = Math.ceil(total / 10);
    expect((await ledgerRepo.list({ page: last, pageSize: 10 })).items.length).toBe(total - (last - 1) * 10);
    expect((await ledgerRepo.list({ page: last + 1, pageSize: 10 })).items).toEqual([]);
    expect((await ledgerRepo.list({ page: 0, pageSize: 10 })).items).toEqual([]);
  });

  it("get returns undefined for an unknown id", async () => {
    await expect(ledgerRepo.get("mv-nope")).resolves.toBeUndefined();
  });
});
