import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalRepository, resetAll } from "./local-store";

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().min(1),
  kind: z.enum(["a", "b", "c"]),
  qty: z.number(),
  note: z.string().optional(),
});
type Row = z.infer<typeof Schema>;

const names = ["Alpha", "Bravo", "Charlie", "delta", "Echo"];
const kinds = ["a", "b", "c"] as const;
// 30 rows: enough for two pages of 25.
const seed = Array.from({ length: 30 }, (_, i) => ({
  id: `r${String(i + 1).padStart(2, "0")}`,
  name: `${names[i % names.length]} ${i + 1}`,
  kind: kinds[i % 3],
  qty: (i * 7) % 11,
}));
const make = (version = 1, name = "rows") => createLocalRepository<Row>({ name, schema: Schema, seed, version });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("list: search", () => {
  it("is case-insensitive in both directions", async () => {
    const repo = make();
    const lower = await repo.list({ search: "bravo" });
    const upper = await repo.list({ search: "BRAVO" });
    expect(lower.total).toBe(6);
    expect(upper.items.map((r) => r.id)).toEqual(lower.items.map((r) => r.id));
    expect((await repo.list({ search: "DELTA" })).total).toBe(6);
  });
  it("empty search returns everything", async () => {
    expect((await make().list({ search: "" })).total).toBe(30);
  });
  it("no match gives total 0 and empty items", async () => {
    const page = await make().list({ search: "zzz-nothing" });
    expect(page).toMatchObject({ items: [], total: 0 });
  });
  it("search combines with filters", async () => {
    const page = await make().list({ search: "alpha", filters: { kind: "a" } });
    expect(page.items.every((r) => r.kind === "a" && /alpha/i.test(r.name))).toBe(true);
    expect(page.total).toBe(page.items.length);
  });
});

describe("list: filters", () => {
  it("exact match, not substring", async () => {
    expect((await make().list({ filters: { name: "Alpha" } })).total).toBe(0);
    expect((await make().list({ filters: { name: "Alpha 1" } })).total).toBe(1);
  });
  it("array filter means any of", async () => {
    const page = await make().list({ filters: { kind: ["a", "c"] } });
    expect(page.total).toBe(20);
    expect(page.items.every((r) => r.kind === "a" || r.kind === "c")).toBe(true);
  });
  it("single-element array equals the scalar filter", async () => {
    const repo = make();
    expect((await repo.list({ filters: { kind: ["b"] } })).total).toBe((await repo.list({ filters: { kind: "b" } })).total);
  });
  it("undefined filter value is ignored", async () => {
    expect((await make().list({ filters: { kind: undefined } })).total).toBe(30);
  });
  it("multiple filters AND together", async () => {
    const page = await make().list({ filters: { kind: "a", qty: 0 } });
    expect(page.items.every((r) => r.kind === "a" && r.qty === 0)).toBe(true);
    expect(page.total).toBe(page.items.length);
  });
  it("filter on a number does not match its string form", async () => {
    expect((await make().list({ filters: { qty: "0" } })).total).toBe(0);
  });
});

describe("list: sort", () => {
  it("asc and desc on strings are reverses of each other (no ties)", async () => {
    const repo = make();
    const asc = (await repo.list({ sort: { field: "id", dir: "asc" }, pageSize: 100 })).items.map((r) => r.id);
    const desc = (await repo.list({ sort: { field: "id", dir: "desc" }, pageSize: 100 })).items.map((r) => r.id);
    expect(asc[0]).toBe("r01");
    expect(desc).toEqual([...asc].reverse());
  });
  it("sorts numbers numerically (10 after 9)", async () => {
    const qtys = (await make().list({ sort: { field: "qty", dir: "asc" }, pageSize: 100 })).items.map((r) => r.qty);
    expect(qtys).toEqual([...qtys].sort((a, b) => a - b));
    expect(qtys.at(-1)).toBe(10);
  });
  it("sort is applied before paging", async () => {
    const page2 = await make().list({ sort: { field: "id", dir: "desc" }, page: 2, pageSize: 10 });
    expect(page2.items[0].id).toBe("r20");
  });
  it("rows missing the sort field do not throw", async () => {
    const repo = make();
    await repo.update("r01", { note: "x" });
    const items = (await repo.list({ sort: { field: "note", dir: "desc" }, pageSize: 100 })).items;
    expect(items).toHaveLength(30);
    expect(items[0].id).toBe("r01");
  });
});

describe("list: paging", () => {
  it("defaults to page 1 and pageSize 25", async () => {
    const page = await make().list();
    expect(page.page).toBe(1);
    expect(page.pageSize).toBe(25);
    expect(page.items).toHaveLength(25);
    expect(page.total).toBe(30);
  });
  it("page 2 holds the remainder, total stays the full count", async () => {
    const page = await make().list({ page: 2 });
    expect(page.items).toHaveLength(5);
    expect(page.items[0].id).toBe("r26");
    expect(page.total).toBe(30);
  });
  it("last full page boundary: pageSize 10, page 3 full, page 4 empty", async () => {
    const repo = make();
    expect((await repo.list({ page: 3, pageSize: 10 })).items).toHaveLength(10);
    const p4 = await repo.list({ page: 4, pageSize: 10 });
    expect(p4.items).toEqual([]);
    expect(p4.total).toBe(30);
  });
  it("far out-of-range page returns empty items with correct total", async () => {
    const page = await make().list({ page: 999 });
    expect(page.items).toEqual([]);
    expect(page.total).toBe(30);
  });
  it("total reflects filters, not page size", async () => {
    const page = await make().list({ filters: { kind: "a" }, pageSize: 3 });
    expect(page.items).toHaveLength(3);
    expect(page.total).toBe(10);
  });
  it("page 0 is out of range and returns empty items", async () => {
    expect((await make().list({ page: 0 })).items).toEqual([]);
  });
  it("negative page is out of range and returns empty items", async () => {
    expect((await make().list({ page: -1, pageSize: 10 })).items).toEqual([]);
  });
});

describe("get", () => {
  it("unknown id resolves to undefined (no throw)", async () => {
    await expect(make().get("nope")).resolves.toBeUndefined();
  });
  it("empty id resolves to undefined", async () => {
    await expect(make().get("")).resolves.toBeUndefined();
  });
  it("finds a seeded row with stamped timestamps", async () => {
    const row = await make().get("r05");
    expect(row?.name).toBe("Echo 5");
    expect(row?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe("create", () => {
  it("adds a unique id and equal createdAt/updatedAt", async () => {
    const repo = make();
    const a = await repo.create({ name: "New", kind: "a", qty: 1 });
    const b = await repo.create({ name: "New", kind: "a", qty: 1 });
    expect(a.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
    expect(a.createdAt).toBe(a.updatedAt);
    expect(Number.isNaN(Date.parse(a.createdAt))).toBe(false);
    expect((await repo.list()).total).toBe(32);
  });
  it("ignores a caller-supplied id/timestamps", async () => {
    const repo = make();
    const row = await repo.create({ name: "N", kind: "a", qty: 1, id: "r01", createdAt: "old" } as never);
    expect(row.id).not.toBe("r01");
    expect(row.createdAt).not.toBe("old");
  });
  it("rejects invalid input with ValidationError + fieldErrors per field", async () => {
    const repo = make();
    const err = await repo.create({ name: "", kind: "zzz" as never, qty: "1" as never }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    const fe = (err as ValidationError).fieldErrors;
    expect(Object.keys(fe).sort()).toEqual(["kind", "name", "qty"]);
    expect(fe.name.length).toBeGreaterThan(0);
  });
  it("rejects missing required field", async () => {
    const err = await make().create({ kind: "a", qty: 1 } as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toHaveProperty("name");
  });
  it("a rejected create does not persist anything", async () => {
    const repo = make();
    await repo.create({ name: "", kind: "a", qty: 1 }).catch(() => undefined);
    expect((await repo.list()).total).toBe(30);
    expect(localStorage.getItem("enzi:v1:rows")).toBeNull();
  });
});

describe("update", () => {
  it("changes updatedAt but keeps createdAt", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const repo = make();
    const created = await repo.create({ name: "N", kind: "a", qty: 1 });
    vi.setSystemTime(new Date("2026-06-01T00:00:00.000Z"));
    const updated = await repo.update(created.id, { qty: 2 });
    expect(updated.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(updated.updatedAt).toBe("2026-06-01T00:00:00.000Z");
    expect(updated.qty).toBe(2);
    expect(updated.name).toBe("N");
  });
  it("seed row createdAt is stable across reads and an update", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const repo = make();
    const first = await repo.get("r01");
    vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
    expect((await repo.get("r01"))?.createdAt).toBe(first?.createdAt);
    vi.setSystemTime(new Date("2026-01-03T00:00:00.000Z"));
    const updated = await repo.update("r01", { qty: 5 });
    expect(updated.createdAt).toBe(first?.createdAt);
  });
  it("patch cannot overwrite id or createdAt", async () => {
    const repo = make();
    await repo.update("r01", { qty: 0 }); // persist first so seed timestamps are fixed
    const before = await repo.get("r01");
    const after = await repo.update("r01", { id: "hijack", createdAt: "x" } as never);
    expect(after.id).toBe("r01");
    expect(after.createdAt).toBe(before?.createdAt);
    expect(await repo.get("hijack")).toBeUndefined();
  });
  it("throws on an unknown id", async () => {
    await expect(make().update("nope", { qty: 1 })).rejects.toThrow();
  });
  it("rejects an invalid patch with ValidationError and leaves the row unchanged", async () => {
    const repo = make();
    const err = await repo.update("r01", { kind: "zzz" as never }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toHaveProperty("kind");
    expect((await repo.get("r01"))?.kind).toBe("a");
  });
  it("an empty patch is valid and still bumps updatedAt", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const repo = make();
    const row = await repo.create({ name: "N", kind: "a", qty: 1 });
    vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
    const after = await repo.update(row.id, {});
    expect(after.updatedAt).toBe("2026-01-02T00:00:00.000Z");
  });
});

describe("remove", () => {
  it("deletes the record", async () => {
    const repo = make();
    await repo.remove("r01");
    expect(await repo.get("r01")).toBeUndefined();
    expect((await repo.list()).total).toBe(29);
  });
  it("removing an unknown id is a no-op", async () => {
    const repo = make();
    await expect(repo.remove("nope")).resolves.toBeUndefined();
    expect((await repo.list()).total).toBe(30);
  });
});

describe("persistence", () => {
  it("writes under enzi:v{version}:{name}", async () => {
    await make(3, "suppliers").create({ name: "N", kind: "a", qty: 1 });
    const raw = localStorage.getItem("enzi:v3:suppliers");
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toHaveLength(31);
  });
  it("a fresh repository instance sees persisted data", async () => {
    const row = await make().create({ name: "Persisted", kind: "b", qty: 9 });
    expect((await make().get(row.id))?.name).toBe("Persisted");
  });
  it("a different version is isolated", async () => {
    await make(1).remove("r01");
    expect(await make(2).get("r01")).toBeDefined();
    expect(await make(1).get("r01")).toBeUndefined();
  });
  it("a different name is isolated", async () => {
    await make(1, "one").remove("r01");
    expect(await make(1, "two").get("r01")).toBeDefined();
  });
  it.each([
    ["corrupted JSON", "{not json"],
    ["empty string", ""],
    ["JSON null", "null"],
    ["JSON object (not array)", '{"a":1}'],
    ["array of invalid rows", '[{"id":"x"}]'],
  ])("%s falls back to the seed", async (_label, raw) => {
    localStorage.setItem("enzi:v1:rows", raw);
    const page = await make().list();
    expect(page.total).toBe(30);
  });
  it("after a corrupted read, a write repairs storage", async () => {
    localStorage.setItem("enzi:v1:rows", "{oops");
    await make().remove("r01");
    expect(JSON.parse(localStorage.getItem("enzi:v1:rows")!)).toHaveLength(29);
  });
  it("resetAll clears enzi keys only and restores the seed", async () => {
    localStorage.setItem("other:key", "keep");
    await make().remove("r01");
    resetAll();
    expect(localStorage.getItem("other:key")).toBe("keep");
    expect(localStorage.getItem("enzi:v1:rows")).toBeNull();
    expect(await make().get("r01")).toBeDefined();
  });
});

describe("no storage access at import or construction", () => {
  it("importing the module and creating a repo do not touch localStorage", async () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    vi.resetModules();
    const mod = await import("./local-store");
    const repo = mod.createLocalRepository<Row>({ name: "lazy", schema: Schema, seed, version: 1 });
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await repo.list();
    expect(getItem).toHaveBeenCalledWith("enzi:v1:lazy");
  });
});
