// @vitest-environment node
// E37.2 edge: a batch save while the server renders, where there is no storage and no trail.
import { z } from "zod";
import { expect, it } from "vitest";
import { createLocalRepository } from "./local-store";

const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });

it("saveAll without storage keeps the batch in memory, and a refused batch changes nothing", async () => {
  expect(typeof window).toBe("undefined");
  const repo = createLocalRepository<z.infer<typeof Schema>>({ name: "mem-batch", schema: Schema, seed: [{ id: "1", name: "Alpha" }], version: 1 });
  await repo.saveAll({ create: [{ name: "Bravo" }, { name: "Charlie" }], update: [{ id: "1", patch: { name: "Able" } }] });
  await expect(repo.saveAll({ create: [{ name: "" }], update: [{ id: "1", patch: { name: "Lost" } }] })).rejects.toThrow();
  expect((await repo.list()).items.map((r) => r.name)).toEqual(["Able", "Bravo", "Charlie"]);
});
