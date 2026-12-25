// E37.1 edges: the read cache must never show old, foreign or half-saved rows.
import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAudit } from "./audit";
import { createLocalRepository, resetAll } from "./local-store";

const checked = vi.fn();
const Schema = z
  .object({
    id: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    name: z.string().min(1),
    lines: z.array(z.object({ qty: z.number() })).optional(),
  })
  .superRefine(checked);
type Row = z.infer<typeof Schema>;

const seed = [
  { id: "1", name: "Alpha", lines: [{ qty: 1 }] },
  { id: "2", name: "Bravo" },
  { id: "3", name: "Charlie" },
];
const KEY = "enzi:v1:cache-edge";
const make = (name = "cache-edge", version = 1) => createLocalRepository<Row>({ name, schema: Schema, seed, version });
type Repo = ReturnType<typeof make>;
const names = async (repo: Repo) => (await repo.list()).items.map((r) => r.name);
const stored = (...rowNames: string[]) =>
  JSON.stringify(rowNames.map((name, i) => ({ id: `s${i}`, name, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" })));

beforeEach(() => {
  localStorage.clear();
  checked.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("changes made elsewhere", () => {
  it("two repositories on one key see each other's writes and do not undo them", async () => {
    const a = make();
    const b = make();
    await a.list();
    await b.list();
    await a.update("1", { name: "From A" });
    expect(await names(b)).toEqual(["From A", "Bravo", "Charlie"]);
    await b.remove("2");
    await a.update("3", { name: "Also A" });
    expect(await names(a)).toEqual(["From A", "Also A"]);
    expect(await names(b)).toEqual(["From A", "Also A"]);
  });

  it("a save straight after another tab's write keeps that tab's rows", async () => {
    const repo = make();
    await repo.list();
    localStorage.setItem(KEY, stored("Other tab"));
    await repo.create({ name: "Mine" });
    expect(await names(repo)).toEqual(["Other tab", "Mine"]);
  });

  it("a demo reset brings the seed back, and the next save starts from the seed", async () => {
    const repo = make();
    await repo.remove("1");
    expect(await names(repo)).toEqual(["Bravo", "Charlie"]);
    resetAll();
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie"]);
    await repo.remove("3");
    expect(await names(repo)).toEqual(["Alpha", "Bravo"]);
  });

  it("text changed away and back shows the right rows each time", async () => {
    const repo = make();
    const [first, second] = [stored("First"), stored("Second", "Third")];
    localStorage.setItem(KEY, first);
    expect(await names(repo)).toEqual(["First"]);
    localStorage.setItem(KEY, second);
    expect(await names(repo)).toEqual(["Second", "Third"]);
    localStorage.setItem(KEY, first);
    expect(await names(repo)).toEqual(["First"]);
  });
});

describe("unreadable text", () => {
  it.each([
    ["cut-off JSON", '[{"id":"1"'],
    ["empty text", ""],
    ["not a list", '{"id":"1"}'],
    ["a row that fails the schema", '[{"id":"1"}]'],
  ])("%s: falls back to the seed after good rows, then a good save is read back", async (_, bad) => {
    const repo = make();
    localStorage.setItem(KEY, stored("Good"));
    expect(await names(repo)).toEqual(["Good"]);
    localStorage.setItem(KEY, bad);
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie"]);
    await repo.update("2", { name: "Repaired" });
    expect(await names(repo)).toEqual(["Alpha", "Repaired", "Charlie"]);
  });
});

describe("separate caches", () => {
  it("a new version starts from its seed and leaves the old version's rows alone", async () => {
    const v1 = make();
    await v1.update("1", { name: "Old shape" });
    await v1.list();
    const v2 = make("cache-edge", 2);
    expect(await names(v2)).toEqual(["Alpha", "Bravo", "Charlie"]);
    await v2.remove("1");
    expect(await names(v1)).toEqual(["Old shape", "Bravo", "Charlie"]);
    expect(await names(v2)).toEqual(["Bravo", "Charlie"]);
  });

  it("a write to one store neither changes nor drops another store's cached rows", async () => {
    const a = make("cache-edge-a");
    const b = make("cache-edge-b");
    await b.list();
    await a.remove("1");
    await a.list();
    checked.mockClear();
    expect(await names(b)).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(checked).not.toHaveBeenCalled();
  });
});

describe("a failed save", () => {
  it.each<[string, (repo: Repo) => Promise<unknown>]>([
    ["create", (r) => r.create({ name: "Lost" })],
    ["update", (r) => r.update("1", { name: "Lost" })],
    ["remove", (r) => r.remove("1")],
    ["saveAll", (r) => r.saveAll({ create: [{ name: "Lost" }], update: [{ id: "1", patch: { name: "Lost" } }] })],
  ])("%s on a full disk leaves storage, the trail and later reads as before", async (_, write) => {
    const repo = make();
    await repo.update("2", { name: "Kept" });
    const before = (await repo.list()).items;
    const snapshot = structuredClone(before);
    const [text, trail] = [localStorage.getItem(KEY), readAudit()];

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(write(repo)).rejects.toThrow("full");
    expect((await repo.list()).items).toEqual(snapshot);
    expect(localStorage.getItem(KEY)).toBe(text);
    expect(readAudit()).toEqual(trail);

    setItem.mockRestore();
    await repo.create({ name: "After" });
    expect(await names(repo)).toEqual(["Alpha", "Kept", "Charlie", "After"]);
  });

  it("a saveAll that fails its checks after a good update shows none of it", async () => {
    const repo = make();
    await repo.list();
    const good = { id: "1", patch: { name: "Half" } };
    await expect(repo.saveAll({ create: [], update: [good, { id: "nope", patch: {} }] })).rejects.toThrow("not found");
    await expect(repo.saveAll({ create: [{ name: "" }], update: [good] })).rejects.toBeInstanceOf(ValidationError);
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("what callers do with the results", () => {
  it("changing the objects create, update and saveAll return, or the input, does not change later reads", async () => {
    const repo = make();
    const input = { name: "New", lines: [{ qty: 5 }] };
    const created = await repo.create(input);
    const updated = await repo.update("1", { lines: [{ qty: 7 }] });
    const batch = await repo.saveAll({ create: [], update: [{ id: "2", patch: { lines: [{ qty: 9 }] } }] });
    for (const row of [created, updated, batch.updated[0]!]) {
      row.name = "Changed";
      row.lines![0]!.qty = 99;
    }
    input.lines[0]!.qty = 99;
    expect(await repo.get(created.id)).toMatchObject({ name: "New", lines: [{ qty: 5 }] });
    expect(await repo.get("1")).toMatchObject({ name: "Alpha", lines: [{ qty: 7 }] });
    expect(await repo.get("2")).toMatchObject({ name: "Bravo", lines: [{ qty: 9 }] });
  });

  it("sorting, cutting or adding to a returned list does not reach the next read or the next save", async () => {
    const repo = make();
    const { items } = await repo.list();
    items.reverse();
    items.splice(0, 2);
    items.push({ ...items[0]!, id: "x", name: "Extra" });
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie"]);
    await repo.create({ name: "Delta" });
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
  });

  it("search, filter, sort and paging work on cached rows without checking them again or changing their order", async () => {
    const repo = make();
    await repo.list();
    checked.mockClear();
    const desc = { field: "name", dir: "desc" } as const;
    expect((await repo.list({ sort: desc, page: 1, pageSize: 2 })).items.map((r) => r.id)).toEqual(["3", "2"]);
    expect(await repo.list({ sort: desc, page: 2, pageSize: 2 })).toMatchObject({ items: [{ id: "1" }], total: 3 });
    expect(await repo.list({ page: 3, pageSize: 2 })).toMatchObject({ items: [], total: 3 });
    expect(await repo.list({ search: "BRAV" })).toMatchObject({ items: [{ id: "2" }], total: 1 });
    expect(await repo.list({ filters: { name: ["Alpha", "Charlie"] } })).toMatchObject({ total: 2 });
    expect(await names(repo)).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(checked).not.toHaveBeenCalled();
  });
});

describe("the audit trail", () => {
  it("has the right before and after through several updates, another tab's write and a remove", async () => {
    const repo = make();
    await repo.update("1", { name: "One" });
    await repo.update("1", { name: "Two", lines: [{ qty: 2 }] });
    localStorage.setItem(KEY, localStorage.getItem(KEY)!.replace('"Two"', '"Other tab"'));
    await repo.saveAll({ create: [], update: [{ id: "1", patch: { name: "Three" } }, { id: "1", patch: { name: "Four" } }] });
    await repo.remove("1");
    const nameChanges = readAudit().map((r) => {
      const c = r.changes.find((x) => x.field === "name");
      return [r.action, c?.before, c?.after];
    });
    expect(nameChanges).toEqual([
      ["update", "Alpha", "One"],
      ["update", "One", "Two"],
      ["update", "Other tab", "Three"],
      ["update", "Three", "Four"],
      ["remove", "Four", undefined],
    ]);
    expect(readAudit()[1]!.changes).toContainEqual({ field: "lines", before: [{ qty: 1 }], after: [{ qty: 2 }] });
  });
});
