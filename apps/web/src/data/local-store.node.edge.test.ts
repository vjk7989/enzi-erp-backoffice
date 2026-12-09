// @vitest-environment node
import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { describe, expect, it } from "vitest";

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().min(1),
});
type Row = z.infer<typeof Schema>;
const seed = [
  { id: "1", name: "Alpha" },
  { id: "2", name: "Bravo" },
];

describe("local repository without window (in-memory fallback)", () => {
  it("runs in an environment with no window or localStorage", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof (globalThis as { localStorage?: unknown }).localStorage).toBe("undefined");
  });

  it("imports without throwing", async () => {
    await expect(import("./local-store")).resolves.toHaveProperty("createLocalRepository");
  });

  it("serves the seed and supports the full CRUD cycle in memory", async () => {
    const { createLocalRepository } = await import("./local-store");
    const repo = createLocalRepository<Row>({ name: "mem", schema: Schema, seed, version: 1 });
    expect((await repo.list()).total).toBe(2);
    const row = await repo.create({ name: "Charlie" });
    expect(await repo.get(row.id)).toMatchObject({ name: "Charlie" });
    const updated = await repo.update(row.id, { name: "Delta" });
    expect(updated.name).toBe("Delta");
    await repo.remove("1");
    expect((await repo.list({ sort: { field: "name", dir: "asc" } })).items.map((r) => r.name)).toEqual([
      "Bravo",
      "Delta",
    ]);
  });

  it("keeps state across calls on the same instance", async () => {
    const { createLocalRepository } = await import("./local-store");
    const repo = createLocalRepository<Row>({ name: "mem2", schema: Schema, seed, version: 1 });
    await repo.remove("2");
    expect(await repo.get("2")).toBeUndefined();
    expect((await repo.list()).total).toBe(1);
  });

  it("still validates writes", async () => {
    const { createLocalRepository } = await import("./local-store");
    const repo = createLocalRepository<Row>({ name: "mem3", schema: Schema, seed, version: 1 });
    await expect(repo.create({ name: "" })).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.update("nope", { name: "x" })).rejects.toThrow();
  });

  it("resetAll is a safe no-op", async () => {
    const { resetAll } = await import("./local-store");
    expect(() => resetAll()).not.toThrow();
  });
});
