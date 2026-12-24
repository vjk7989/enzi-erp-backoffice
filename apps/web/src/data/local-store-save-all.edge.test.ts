import { ValidationError } from "@enzi/domain";
import { readCsv } from "@enzi/domain/csv";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toCsv } from "../modules/buying/reports/csv";
import { AUDIT_KEY, createLocalRepository, type AuditRow } from "./local-store";

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().min(1),
});
type Row = z.infer<typeof Schema>;

const STORE = "enzi:v1:rows";
const make = () =>
  createLocalRepository<Row>({ name: "rows", schema: Schema, seed: [{ id: "1", name: "Alpha" }], version: 1, idPrefix: "row" });
const stored = () => [localStorage.getItem(STORE), localStorage.getItem(AUDIT_KEY)];
const trail = () => {
  const text = localStorage.getItem(AUDIT_KEY);
  return text ? text.split("\n").map((l) => JSON.parse(l) as AuditRow) : [];
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("readCsv reads the real toCsv back (AC3)", () => {
  it("returns every text cell as written, numbers as their text, with line numbers after multi-line cells", () => {
    const head = ["code", "name", "price"];
    const text = toCsv(head, [
      ["=HYPERLINK(1)", 'a "b", c', -5],
      ["+91 98", "two\r\nlines", 0],
      ["@home", " pad ", 1234.5],
      ["\tstart", "", 7],
    ]);
    const result = readCsv(text);
    if ("error" in result) throw new Error(result.error);
    expect(result.headings).toEqual(head);
    expect(result.rows.map((r) => [r.line, r.cells])).toEqual([
      [2, ["=HYPERLINK(1)", 'a "b", c', "-5"]],
      [3, ["+91 98", "two\r\nlines", "0"]],
      [5, ["@home", " pad ", "1234.5"]],
      [6, ["\tstart", "", "7"]],
    ]);
  });

  it("loses the apostrophe of text that already starts with ' before a formula start (accepted limitation, ADR-218)", () => {
    // toCsv leaves "'=x" as it is, and readCsv takes the apostrophe off as if toCsv had added it.
    const result = readCsv(toCsv(["a"], [["'=x"]]));
    if ("error" in result) throw new Error(result.error);
    expect(result.rows[0]!.cells).toEqual(["=x"]);
  });
});

describe("saveAll edges (AC7)", () => {
  it("an empty batch changes no record and writes no audit line", async () => {
    const result = await make().saveAll({ create: [], update: [] });
    expect(result).toEqual({ created: [], updated: [] });
    expect((await make().list()).items.map((r) => r.name)).toEqual(["Alpha"]);
    expect(trail()).toEqual([]);
  });

  it("an invalid update leaves the store and the trail as they were", async () => {
    const repo = make();
    await repo.create({ name: "Bravo" });
    const before = stored();
    await expect(
      repo.saveAll({ create: [{ name: "Charlie" }], update: [{ id: "1", patch: { name: "" } }] }),
    ).rejects.toThrow(ValidationError);
    expect(stored()).toEqual(before);
  });

  it("a full disk on the store write adds no audit line", async () => {
    const repo = make();
    await repo.create({ name: "Bravo" });
    const before = stored();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === STORE) throw new DOMException("full", "QuotaExceededError");
      real.call(this, key, value);
    });
    await expect(repo.saveAll({ create: [{ name: "New" }], update: [{ id: "1", patch: { name: "Able" } }] })).rejects.toThrow(
      "full",
    );
    expect(stored()).toEqual(before);
  });

  it("creates and updates in one batch: unique prefixed ids, createdAt kept on updates", async () => {
    const repo = make();
    const first = (await repo.list()).items[0]!;
    const { created, updated } = await repo.saveAll({
      create: [{ name: "Bravo" }, { name: "Bravo" }],
      update: [{ id: "1", patch: { name: "Able" } }],
    });
    expect(new Set(created.map((r) => r.id)).size).toBe(2);
    expect(created.every((r) => r.id.startsWith("row-") && r.createdAt === r.updatedAt)).toBe(true);
    expect(updated[0]).toMatchObject({ id: "1", name: "Able", createdAt: first.createdAt });
    expect((await make().list()).items.map((r) => r.name)).toEqual(["Able", "Bravo", "Bravo"]);
    expect(trail()).toHaveLength(3);
  });

  it("a patch cannot change the id or createdAt", async () => {
    const repo = make();
    const first = (await repo.list()).items[0]!;
    const patch = { name: "Able", id: "hijack", createdAt: "2000-01-01T00:00:00.000Z" } as Partial<Row>;
    await repo.saveAll({ create: [], update: [{ id: "1", patch }] });
    const rows = (await make().list()).items;
    expect(rows.map((r) => [r.id, r.createdAt])).toEqual([["1", first.createdAt]]);
  });

  it("an update that changes nothing writes no audit line; a changed one writes one", async () => {
    const repo = make();
    await repo.saveAll({ create: [], update: [{ id: "1", patch: { name: "Alpha" } }] });
    expect(trail()).toEqual([]);
    await repo.saveAll({ create: [], update: [{ id: "1", patch: { name: "Able" } }] });
    expect(trail().map((a) => [a.store, a.recordId, a.action])).toEqual([["rows", "1", "update"]]);
  });

  it("two updates of one id in a batch apply in order", async () => {
    const repo = make();
    const { updated } = await repo.saveAll({
      create: [],
      update: [
        { id: "1", patch: { name: "Able" } },
        { id: "1", patch: { name: "Baker" } },
      ],
    });
    expect(updated.map((r) => r.name)).toEqual(["Able", "Baker"]);
    expect((await make().list()).items.map((r) => r.name)).toEqual(["Baker"]);
  });
});
