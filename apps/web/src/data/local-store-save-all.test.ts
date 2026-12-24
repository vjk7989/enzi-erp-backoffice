import { ValidationError } from "@enzi/domain";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUDIT_KEY, createLocalRepository, type AuditRow } from "./local-store";

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().min(1),
});
type Row = z.infer<typeof Schema>;

const make = () =>
  createLocalRepository<Row>({ name: "rows", schema: Schema, seed: [{ id: "1", name: "Alpha" }], version: 1, idPrefix: "row" });
const stored = () => [localStorage.getItem("enzi:v1:rows"), localStorage.getItem(AUDIT_KEY)];
const trail = () => (localStorage.getItem(AUDIT_KEY) ?? "").split("\n").map((l) => JSON.parse(l) as AuditRow);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("saveAll", () => {
  it("writes the store once and audits each record", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    const { created, updated } = await make().saveAll({
      create: [{ name: "Bravo" }, { name: "Charlie" }],
      update: [{ id: "1", patch: { name: "Able" } }],
    });
    expect(set.mock.calls.filter(([key]) => key === "enzi:v1:rows")).toHaveLength(1);
    expect((await make().list()).items.map((r) => r.name)).toEqual(["Able", "Bravo", "Charlie"]);
    expect(created.every((r) => r.id.startsWith("row-"))).toBe(true);
    expect(trail().map((a) => [a.action, a.recordId])).toEqual([
      ["update", updated[0]!.id],
      ["create", created[0]!.id],
      ["create", created[1]!.id],
    ]);
  });

  it("changes nothing when a row is invalid, an id is unknown or the disk is full", async () => {
    const repo = make();
    await repo.create({ name: "Bravo" });
    const before = stored();
    const good = { create: [{ name: "New" }], update: [{ id: "1", patch: { name: "Able" } }] };

    await expect(repo.saveAll({ ...good, create: [{ name: "New" }, { name: "" }] })).rejects.toThrow(ValidationError);
    await expect(repo.saveAll({ ...good, update: [...good.update, { id: "nope", patch: {} }] })).rejects.toThrow("not found");
    expect(stored()).toEqual(before);

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(repo.saveAll(good)).rejects.toThrow("full");
    expect(stored()).toEqual(before);
  });
});
