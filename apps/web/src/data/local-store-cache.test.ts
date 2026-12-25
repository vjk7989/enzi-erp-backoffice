import { z } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalRepository } from "./local-store";

const parsed = vi.fn();
const Schema = z
  .object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string(), note: z.string().optional() })
  .superRefine(parsed);
type Row = z.infer<typeof Schema>;
const KEY = "enzi:v1:cached";
const make = () => createLocalRepository<Row>({ name: "cached", schema: Schema, seed: [{ id: "1", name: "Seed" }], version: 1 });

beforeEach(() => {
  localStorage.clear();
  parsed.mockClear();
  vi.restoreAllMocks();
});

describe("read cache", () => {
  it("parses and checks only when the stored text changed", async () => {
    const repo = make();
    await repo.create({ name: "New" });
    await repo.list();
    parsed.mockClear();
    const parse = vi.spyOn(JSON, "parse");
    await repo.list();
    await repo.get("1");
    expect(parse).not.toHaveBeenCalled();
    expect(parsed).not.toHaveBeenCalled();
  });

  it("sees a direct write and a cleared store", async () => {
    const repo = make();
    await repo.update("1", { name: "Mine" });
    expect((await repo.get("1"))?.name).toBe("Mine");
    localStorage.setItem(KEY, localStorage.getItem(KEY)!.replace("Mine", "Theirs"));
    expect((await repo.get("1"))?.name).toBe("Theirs");
    localStorage.clear();
    expect((await repo.get("1"))?.name).toBe("Seed");
  });

  it("is not changed by changing the returned array", async () => {
    const repo = make();
    (await repo.list({ pageSize: 10 })).items.length = 0;
    expect((await repo.list()).total).toBe(1);
  });

  it("reads back what was stored, not the object that was saved", async () => {
    const repo = make();
    await repo.create({ name: "New", note: undefined });
    const stored = (await repo.list()).items[1]!;
    expect("note" in stored).toBe(false);
  });

  it("keeps the old rows when a save fails", async () => {
    const repo = make();
    await repo.create({ name: "New" });
    await repo.list();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await expect(repo.update("1", { name: "Lost" })).rejects.toThrow("full");
    await expect(repo.create({ name: "Lost" })).rejects.toThrow("full");
    expect((await repo.list()).items.map((r) => r.name)).toEqual(["Seed", "New"]);
  });
});
