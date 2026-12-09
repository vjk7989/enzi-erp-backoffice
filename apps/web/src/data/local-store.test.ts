import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { beforeEach, describe, expect, it } from "vitest";
import { createLocalRepository, resetAll } from "./local-store";

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().min(1),
  kind: z.enum(["a", "b"]),
  qty: z.number(),
});
type Row = z.infer<typeof Schema>;

const seed = [
  { id: "1", name: "Alpha", kind: "a" as const, qty: 3 },
  { id: "2", name: "Bravo", kind: "b" as const, qty: 1 },
  { id: "3", name: "Charlie", kind: "a" as const, qty: 2 },
];
const make = () => createLocalRepository<Row>({ name: "rows", schema: Schema, seed, version: 1 });

beforeEach(() => localStorage.clear());

describe("list", () => {
  it("searches, filters, sorts and paginates", async () => {
    const repo = make();
    expect((await repo.list({ search: "brav" })).items.map((r) => r.id)).toEqual(["2"]);
    expect((await repo.list({ filters: { kind: "a" } })).total).toBe(2);
    expect((await repo.list({ sort: { field: "qty", dir: "desc" } })).items.map((r) => r.qty)).toEqual([3, 2, 1]);
    const p = await repo.list({ sort: { field: "name", dir: "asc" }, page: 2, pageSize: 2 });
    expect(p).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(p.items.map((r) => r.id)).toEqual(["3"]);
  });
});

describe("writes", () => {
  it("persists create/update/remove across a new instance", async () => {
    const repo = make();
    const c = await repo.create({ name: "Delta", kind: "b", qty: 9 });
    expect(c.id).toBeTruthy();
    await repo.update("1", { qty: 10 });
    await repo.remove("2");
    const again = make();
    const { items } = await again.list();
    expect(items.map((r) => r.name).sort()).toEqual(["Alpha", "Charlie", "Delta"]);
    expect((await again.get("1"))?.qty).toBe(10);
    expect(localStorage.getItem("enzi:v1:rows")).not.toBeNull();
  });

  it("rejects invalid writes with field errors and stores nothing", async () => {
    const repo = make();
    const err = await repo.create({ name: "", kind: "z", qty: 1 } as never).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.keys(err.fieldErrors).sort()).toEqual(["kind", "name"]);
    await expect(repo.update("1", { name: "" })).rejects.toBeInstanceOf(ValidationError);
    expect(localStorage.getItem("enzi:v1:rows")).toBeNull();
  });

  it("rejects update of a missing id", async () => {
    await expect(make().update("nope", { qty: 1 })).rejects.toThrow(/not found/);
  });
});

describe("storage", () => {
  it("falls back to seed on corrupted storage", async () => {
    localStorage.setItem("enzi:v1:rows", "{not json");
    expect((await make().list()).total).toBe(3);
    localStorage.setItem("enzi:v1:rows", JSON.stringify([{ id: "x" }]));
    expect((await make().list()).total).toBe(3);
  });

  it("resetAll restores the seed", async () => {
    const repo = make();
    await repo.remove("1");
    resetAll();
    expect((await repo.list()).total).toBe(3);
  });

  it("does not touch storage at import time", async () => {
    localStorage.clear();
    await import("./local-store");
    expect(localStorage.length).toBe(0);
  });
});
