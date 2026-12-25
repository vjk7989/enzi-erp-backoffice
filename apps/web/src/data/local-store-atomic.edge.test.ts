// E37.2 edges: a batch save writes the trail and the store together or not at all, also when the browser's storage is full.
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_KEY, createLocalRepository, type AuditRow } from "./local-store";

const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });
type Row = z.infer<typeof Schema>;

const STORE = "enzi:v1:things";
const FULL = "This browser's storage is full. Export what you need, then reset the demo data.";
const make = (name = "things") =>
  createLocalRepository<Row>({ name, schema: Schema, seed: [{ id: "1", name: "Alpha" }], version: 1, idPrefix: "th" });

const stored = () => [localStorage.getItem(STORE), localStorage.getItem(AUDIT_KEY)];
const trail = () => (localStorage.getItem(AUDIT_KEY) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as AuditRow);
const names = async (repo = make()) => (await repo.list({ pageSize: 10_000 })).items.map((r) => r.name);
const mixed = { create: [{ name: "Charlie" }, { name: "Delta" }], update: [{ id: "1", patch: { name: "Able" } }] };

const realSet = Storage.prototype.setItem;
/** Refuses every write to the keys given. */
const refuse = (keys: string[], error: unknown = new DOMException("full", "QuotaExceededError")) =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (keys.includes(k)) throw error;
    realSet.call(this, k, v);
  });
/** A browser with `room` characters left: like a real quota, it counts everything that is stored. */
const leaveRoom = (room: number) => {
  const used = () => Object.keys(localStorage).reduce((n, k) => n + k.length + localStorage.getItem(k)!.length, 0);
  const limit = used() + room;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    const old = this.getItem(k);
    const freed = old === null ? 0 : k.length + old.length;
    if (used() - freed + k.length + v.length > limit) throw new DOMException("full", "QuotaExceededError");
    realSet.call(this, k, v);
  });
};
const oldLines = (n: number) => Array.from({ length: n }, (_, i) => JSON.stringify({ id: `old-${i}` }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("storage full during a mixed saveAll", () => {
  it("is all or none at every edge of the space left, and the next save works", async () => {
    const repo = make();
    await repo.create({ name: "Bravo" });
    const before = stored();
    // Ids and times always have the same length, so one trial run gives the exact space the save needs.
    await repo.saveAll(mixed);
    const [storeNeeds, trailNeeds] = stored().map((text, i) => text!.length - before[i]!.length);
    const total = storeNeeds! + trailNeeds!;

    for (const room of [trailNeeds! - 1, trailNeeds!, total - 1]) {
      localStorage.setItem(STORE, before[0]!);
      localStorage.setItem(AUDIT_KEY, before[1]!);
      leaveRoom(room);
      await expect(repo.saveAll(mixed), `room for ${room} of ${total}`).rejects.toThrow(FULL);
      expect(stored(), `room for ${room} of ${total}`).toEqual(before);
      expect(await names(repo)).toEqual(["Alpha", "Bravo"]);
      vi.restoreAllMocks();
    }

    leaveRoom(total);
    await repo.saveAll(mixed);
    expect(await names(repo)).toEqual(["Able", "Bravo", "Charlie", "Delta"]);
    expect(trail().slice(1).map((l) => l.action)).toEqual(["update", "create", "create"]);
  });

  it("leaves no trail behind when there was none before", async () => {
    refuse([STORE]);
    await expect(make().saveAll(mixed)).rejects.toThrow(FULL);
    expect(stored()).toEqual([null, null]);
    expect(await names()).toEqual(["Alpha"]);
  });

  it("puts back the old lines that the cap had cut off", async () => {
    localStorage.setItem(AUDIT_KEY, oldLines(2000).join("\n"));
    const before = stored();
    refuse([STORE]);
    await expect(make().saveAll(mixed)).rejects.toThrow(FULL);
    expect(stored()).toEqual(before);
  });

  it("gives a DOMException with the plain sentence for the Firefox name too", async () => {
    refuse([AUDIT_KEY], new DOMException("reached", "NS_ERROR_DOM_QUOTA_REACHED"));
    const error = await make().saveAll(mixed).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: "QuotaExceededError", message: FULL });
  });

  it.each([STORE, AUDIT_KEY])("passes another error at %s through unchanged and still saves nothing", async (key) => {
    const other = new DOMException("blocked", "SecurityError");
    refuse([key], other);
    await expect(make().saveAll(mixed)).rejects.toBe(other);
    expect(stored()).toEqual([null, null]);
  });
});

describe("the trail cap and a batch of three", () => {
  it.each([
    [1997, "old-0"], // exactly 2,000 lines: all stay
    [1998, "old-1"], // one over: only the oldest goes
  ])("%i old lines: the first line kept is %s", async (n, first) => {
    localStorage.setItem(AUDIT_KEY, oldLines(n).join("\n"));
    await make().saveAll(mixed);
    const lines = trail();
    expect(lines).toHaveLength(2000);
    expect(lines[0]!.id).toBe(first);
    expect(lines.slice(-3).map((l) => l.action)).toEqual(["update", "create", "create"]);
  });

  it("a batch larger than the cap keeps all its rows and its last 2,000 lines", async () => {
    localStorage.setItem(AUDIT_KEY, oldLines(5).join("\n"));
    const { created } = await make().saveAll({ create: Array.from({ length: 2001 }, (_, i) => ({ name: `n${i}` })), update: [] });
    expect(await names()).toHaveLength(2002);
    expect(trail().map((l) => l.recordId)).toEqual(created.slice(1).map((r) => r.id));
  });
});

describe("outside the audited batch", () => {
  it("a store that is not audited saves with a full trail, and never touches the trail", async () => {
    localStorage.setItem(AUDIT_KEY, "kept");
    const repo = make("outbox");
    refuse([AUDIT_KEY]);
    await repo.saveAll(mixed);
    vi.restoreAllMocks();
    refuse(["enzi:v1:outbox"]);
    await expect(repo.saveAll({ create: [{ name: "Echo" }], update: [] })).rejects.toThrow(FULL);
    expect(await names(repo)).toEqual(["Able", "Charlie", "Delta"]);
    expect(localStorage.getItem(AUDIT_KEY)).toBe("kept");
  });

  it("single create, update and remove still save when only the trail is full, and say so when the store is", async () => {
    const repo = make();
    refuse([AUDIT_KEY]);
    const row = await repo.create({ name: "Bravo" });
    await repo.update(row.id, { name: "Baker" });
    await repo.remove("1");
    expect(await names(repo)).toEqual(["Baker"]);
    vi.restoreAllMocks();

    const before = stored();
    refuse([STORE]);
    await expect(repo.create({ name: "Echo" })).rejects.toThrow(FULL);
    await expect(repo.update(row.id, { name: "Echo" })).rejects.toThrow(FULL);
    await expect(repo.remove(row.id)).rejects.toThrow(FULL);
    expect(stored()).toEqual(before);
  });
});
