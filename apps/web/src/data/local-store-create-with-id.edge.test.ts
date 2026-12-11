// S3.2.4 edge cases: createWithId (a record whose id is already on other records) and create delegating to it.
import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepository } from "./local-store";

const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });
type Row = z.infer<typeof Schema>;
const Strict = Schema.extend({ id: z.string().min(1) });

const seed = [
  { id: "a1", name: "Alpha" },
  { id: "b2", name: "Bravo" },
];
const make = (schema: z.ZodType<Row> = Schema, idPrefix?: string) => createLocalRepository<Row>({ name: "with-id", schema, seed, version: 1, idPrefix });

beforeEach(() => localStorage.clear());

describe("createWithId", () => {
  it("stores the row under the given id, stamped, and get finds it", async () => {
    const repo = make();
    const row = await repo.createWithId("ord-given", { name: "Given" });
    expect(row).toMatchObject({ id: "ord-given", name: "Given" });
    expect(row.createdAt).toBe(row.updatedAt);
    expect(Number.isNaN(Date.parse(row.createdAt))).toBe(false);
    expect(await repo.get("ord-given")).toEqual(row);
    expect((await repo.list()).total).toBe(3);
  });

  it("persists: a fresh repository on the same key sees the row", async () => {
    await make().createWithId("kept", { name: "Kept" });
    expect(await make().get("kept")).toMatchObject({ name: "Kept" });
  });

  it("refuses an id that a seed row already has, and leaves that row alone", async () => {
    const repo = make();
    const before = await repo.get("a1");
    await expect(repo.createWithId("a1", { name: "Overwrite" })).rejects.toThrow();
    const rows = (await repo.list({ pageSize: 100 })).items.filter((r) => r.id === "a1");
    expect(rows).toEqual([before]);
  });

  it("refuses an id created a moment ago", async () => {
    const repo = make();
    await repo.createWithId("x", { name: "First" });
    await expect(repo.createWithId("x", { name: "Second" })).rejects.toThrow();
    expect((await repo.list({ pageSize: 100 })).items.filter((r) => r.id === "x").map((r) => r.name)).toEqual(["First"]);
  });

  it("two creates with the same id at once leave exactly one row", async () => {
    const repo = make();
    const results = await Promise.allSettled([repo.createWithId("same", { name: "One" }), repo.createWithId("same", { name: "Two" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await repo.list({ pageSize: 100 })).items.filter((r) => r.id === "same")).toHaveLength(1);
  });

  it("refuses an empty id when the schema requires one", async () => {
    const repo = make(Strict);
    await expect(repo.createWithId("", { name: "Blank" })).rejects.toBeInstanceOf(ValidationError);
    expect((await repo.list()).total).toBe(2);
  });

  it("refuses an empty id even when the schema would allow it", async () => {
    const repo = make();
    await expect(repo.createWithId("", { name: "Blank" })).rejects.toThrow();
    expect((await repo.list()).total).toBe(2);
  });

  it("an invalid row is refused with ValidationError and nothing is saved", async () => {
    const repo = make();
    await expect(repo.createWithId("bad", { name: "" })).rejects.toBeInstanceOf(ValidationError);
    expect(await repo.get("bad")).toBeUndefined();
  });

  it("the given id wins over an id inside the input, and the input is not changed", async () => {
    const repo = make();
    const input = Object.freeze({ id: "smuggled", name: "Frozen" }) as unknown as { name: string };
    const row = await repo.createWithId("chosen", input);
    expect(row.id).toBe("chosen");
    expect(input).toEqual({ id: "smuggled", name: "Frozen" });
    expect(await repo.get("smuggled")).toBeUndefined();
  });
});

describe("create after the createWithId refactor", () => {
  it("still ignores a supplied id and uses the prefix", async () => {
    const repo = make(Schema, "ord");
    const row = await repo.create({ id: "a1", name: "Sneaky" } as unknown as { name: string });
    expect(row.id).toMatch(/^ord-[0-9a-f-]{36}$/);
    expect((await repo.get("a1"))!.name).toBe("Alpha");
  });

  it("without a prefix the id is a bare uuid", async () => {
    const row = await make().create({ name: "Plain" });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("two creates at once both land with distinct ids", async () => {
    const repo = make();
    const [a, b] = await Promise.all([repo.create({ name: "One" }), repo.create({ name: "Two" })]);
    expect(a.id).not.toBe(b.id);
    expect((await repo.list()).total).toBe(4);
  });
});
