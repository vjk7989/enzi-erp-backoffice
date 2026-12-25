// @vitest-environment node
// E37.1 edges on the server, where there is no storage: rows live in memory, and load() hands out a copy of the list.
import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { describe, expect, it } from "vitest";
import { createLocalRepository } from "./local-store";

const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });
type Row = z.infer<typeof Schema>;
const make = () =>
  createLocalRepository<Row>({
    name: "cache-node",
    schema: Schema,
    seed: [
      { id: "1", name: "Alpha" },
      { id: "2", name: "Bravo" },
    ],
    version: 1,
  });
const names = async (repo: ReturnType<typeof make>) => (await repo.list()).items.map((r) => r.name);

describe("read cache without storage", () => {
  it("keeps every kind of write, and changing a returned list does not change the rows", async () => {
    expect(typeof window).toBe("undefined");
    const repo = make();
    await repo.update("1", { name: "One" });
    await repo.saveAll({ create: [{ name: "Three" }], update: [{ id: "2", patch: { name: "Two" } }] });
    (await repo.list()).items.reverse().pop();
    expect(await names(repo)).toEqual(["One", "Two", "Three"]);
    await repo.remove("1");
    expect(await names(repo)).toEqual(["Two", "Three"]);
  });

  it("a rejected saveAll changes nothing, and two repositories do not share rows", async () => {
    const [a, b] = [make(), make()];
    await expect(a.saveAll({ create: [{ name: "" }], update: [{ id: "1", patch: { name: "Half" } }] })).rejects.toBeInstanceOf(ValidationError);
    expect(await names(a)).toEqual(["Alpha", "Bravo"]);
    await a.remove("1");
    expect(await names(b)).toEqual(["Alpha", "Bravo"]);
  });
});
