// E39.1 edges (R2): no pay value may be readable in the trail, in storage or on the audit page; other stores keep theirs.
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { AuditPage } from "@/src/modules/settings/audit-page";
import { queryAudit, readAudit } from "./audit";
import { AUDIT_KEY, createLocalRepository, resetAll } from "./local-store";
import { AppProviders } from "./providers";
import { SESSION_KEY } from "./session";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings/audit", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const Schema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  status: z.string(),
  basicMinor: z.number().int().nonnegative(),
  /** A list of parts and a nested object, as a payroll run has. */
  parts: z.array(z.object({ name: z.string(), amountMinor: z.number() })),
  totals: z.object({ net: z.object({ amountMinor: z.number() }) }),
  note: z.string().optional(),
});
type Row = z.infer<typeof Schema>;

/** Every amount below is one of these, in digits or as printed money. */
const AMOUNTS = /7111111|7222222|7333333|7444444|7555555|7666666|71,111|72,222/;
const seed = [{ id: "seed-1", status: "open", basicMinor: 7111111, parts: [{ name: "Basic", amountMinor: 7222222 }], totals: { net: { amountMinor: 7333333 } } }];
const input = { status: "draft", basicMinor: 7444444, parts: [{ name: "Basic", amountMinor: 7555555 }], totals: { net: { amountMinor: 7666666 } }, note: "Net pay ₹71,111.11" };
const make = (name: string) => createLocalRepository<Row>({ name, schema: Schema, seed, version: 1 });
const raw = () => localStorage.getItem(AUDIT_KEY) ?? "";

/** Each way a row can be written, each with other amounts than before. */
async function writeEveryWay(name: string) {
  const repo = make(name);
  const { id } = await repo.create(input);
  await repo.createWithId("fixed-1", input);
  await repo.update(id, { parts: [{ name: "Basic", amountMinor: 7111111 }, { name: "House rent", amountMinor: 7222222 }] });
  await repo.update(id, { totals: { net: { amountMinor: 7333333 } } });
  await repo.update(id, { note: "Net pay ₹72,222.22" });
  await repo.update(id, { note: undefined });
  await repo.saveAll({ create: [input], update: [{ id: "seed-1", patch: { basicMinor: 7555555, parts: [] } }] });
  await repo.remove(id);
  await repo.remove("seed-1");
}

beforeEach(() => {
  resetAll();
  localStorage.setItem(SESSION_KEY, "usr-devika");
});
afterEach(() => vi.restoreAllMocks());

describe.each(["staff-pay", "payroll-runs"])("the trail of %s", (name) => {
  it("holds no amount after every kind of write, nested values, lists and text included", async () => {
    await writeEveryWay(name);
    expect(raw()).not.toMatch(AMOUNTS);
    const rows = readAudit();
    expect(rows.map((r) => r.action)).toEqual(["create", "create", "update", "update", "update", "update", "update", "create", "remove", "remove"]);
    for (const c of rows.flatMap((r) => r.changes)) expect(c).toEqual({ field: c.field, before: "hidden", after: "hidden" });
  });

  it("no key in the browser but the store itself holds an amount", async () => {
    await writeEveryWay(name);
    const holding = Object.keys(localStorage).filter((k) => AMOUNTS.test(localStorage.getItem(k)!));
    expect(holding).toEqual([`enzi:v1:${name}`]);
  });

  it("still says which field changed, on which record, by whom and when; an unchanged save adds no line", async () => {
    const repo = make(name);
    await repo.update("seed-1", { basicMinor: 7444444, status: "open" });
    await repo.update("seed-1", { basicMinor: 7444444 });
    await repo.saveAll({ create: [], update: [{ id: "seed-1", patch: { parts: [{ name: "Basic", amountMinor: 7222222 }] } }] });
    const rows = readAudit();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ store: name, recordId: "seed-1", action: "update", by: "usr-devika", changes: [{ field: "basicMinor", before: "hidden", after: "hidden" }] });
    expect(Number.isNaN(Date.parse(rows[0].at))).toBe(false);
  });

  it("a refused save leaves no line, and a save that does not fit puts the old trail back", async () => {
    const repo = make(name);
    await repo.update("seed-1", { status: "approved" });
    const before = raw();
    await expect(repo.saveAll({ create: [{ ...input, basicMinor: -7444444 }], update: [] })).rejects.toThrow();
    await expect(repo.update("seed-1", { basicMinor: 7444444.5 })).rejects.toThrow();
    expect(raw()).toBe(before);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === `enzi:v1:${name}`) throw new DOMException("full", "QuotaExceededError");
      real.call(this, key, value);
    });
    await expect(repo.saveAll({ create: [input], update: [] })).rejects.toThrow();
    expect(raw()).toBe(before);
    expect(raw()).not.toMatch(AMOUNTS);
  });
});

describe("other stores", () => {
  // Names close to the hidden two: the match must be on the whole name.
  it.each(["staff", "payment-runs", "staff-pay-notes"])("%s is audited with its values, as before", async (name) => {
    const repo = make(name);
    await repo.createWithId("n1", input);
    await repo.update("n1", { basicMinor: 7111111 });
    await repo.saveAll({ create: [], update: [{ id: "n1", patch: { totals: { net: { amountMinor: 7222222 } } } }] });
    await repo.remove("n1");
    const [created, updated, saved, removed] = readAudit();
    expect(created.changes).toContainEqual({ field: "basicMinor", after: 7444444 });
    expect(created.changes).toContainEqual({ field: "parts", after: [{ name: "Basic", amountMinor: 7555555 }] });
    expect(updated.changes).toEqual([{ field: "basicMinor", before: 7444444, after: 7111111 }]);
    expect(saved.changes).toEqual([{ field: "totals", before: { net: { amountMinor: 7666666 } }, after: { net: { amountMinor: 7222222 } } }]);
    expect(removed.changes).toContainEqual({ field: "basicMinor", before: 7111111 });
    expect(raw()).not.toContain("hidden");
  });

  it("a hidden store's line leaves the older lines of other stores exactly as they were", async () => {
    await make("staff").update("seed-1", { basicMinor: 7444444 });
    const before = raw();
    await make("staff-pay").update("seed-1", { basicMinor: 7555555 });
    expect(raw().startsWith(`${before}\n`)).toBe(true);
    expect(raw().slice(before.length)).not.toMatch(AMOUNTS);
  });
});

describe("reading the trail", () => {
  it.each(["usr-anil", "usr-sujith"])("%s reads hidden values and no amount on the audit page", async (user) => {
    await writeEveryWay("staff-pay");
    await writeEveryWay("payroll-runs");
    localStorage.setItem(SESSION_KEY, user);
    render(<AuditPage />, { wrapper: AppProviders });
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(21)); // the heading and 2 × 10 changes
    const text = document.body.textContent ?? "";
    expect(text).toContain("basicMinor: hidden → hidden");
    expect(document.documentElement.outerHTML).not.toMatch(AMOUNTS);
    expect(JSON.stringify(queryAudit({ pageSize: 1000 }))).not.toMatch(AMOUNTS);
  });
});
