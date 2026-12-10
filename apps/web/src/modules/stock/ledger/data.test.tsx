import { ValidationError } from "@enzi/domain";
import { transferOut, type NewMovement } from "@enzi/domain/stock/ledger";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/src/data/local-store";
import * as ledger from "./data";
import { ledgerRepo, useAppendMovements, useBalances, useMovements } from "./data";

const AT = "2026-12-10T09:00:00.000Z";
const mv = (over: Partial<NewMovement> = {}): NewMovement => ({
  at: AT, skuId: "sku-test", locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 5, kind: "receipt", by: "tester", ...over,
});
const count = async () => (await ledgerRepo.list({ pageSize: 100000 })).total;

beforeEach(() => resetAll());

describe("ledger repository", () => {
  it("lists the seed and gets one by id", async () => {
    const page = await ledgerRepo.list({ pageSize: 5 });
    expect(page.total).toBeGreaterThan(100);
    expect((await ledgerRepo.get(page.items[0].id))?.id).toBe(page.items[0].id);
  });

  it("appends a batch, stamping ids and timestamps", async () => {
    const before = await count();
    const out = await ledgerRepo.append([mv(), mv({ qty: 2 })]);
    expect(out).toHaveLength(2);
    expect(new Set(out.map((m) => m.id)).size).toBe(2);
    expect(out[0].id).toMatch(/^mv-/);
    expect(out[0].createdAt).toBeTruthy();
    expect(await count()).toBe(before + 2);
  });

  it("writes nothing when one movement of the batch is invalid", async () => {
    const before = await count();
    await expect(ledgerRepo.append([mv(), mv({ qty: 0 })])).rejects.toBeInstanceOf(ValidationError);
    expect(await count()).toBe(before);
  });

  it("writes nothing when the batch would make a balance negative", async () => {
    const before = await count();
    const err = await ledgerRepo
      .append([mv({ skuId: "sku-new", qty: 3 }), transferOut({ skuId: "sku-test", locationId: "loc-bhiwandi", ownerId: "co-in", qty: 1, at: AT, by: "t", refId: "r" })])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors._[0]).toMatch(/Not enough stock/);
    expect(await count()).toBe(before);
  });

  it("serialises concurrent batches so they cannot both spend the same stock", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-race", qty: 5 })]);
    const out = (qty: number) => transferOut({ skuId: "sku-race", locationId: "loc-bhiwandi", ownerId: "co-in", qty, at: AT, by: "t", refId: "r" });
    const results = await Promise.allSettled([ledgerRepo.append([out(4)]), ledgerRepo.append([out(4)])]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("is append-only: the exported API has no update or remove", () => {
    expect(Object.keys(ledgerRepo).sort()).toEqual(["append", "get", "list"]);
    for (const name of ["update", "remove", "create"]) {
      expect((ledgerRepo as unknown as Record<string, unknown>)[name]).toBeUndefined();
      expect((ledger as Record<string, unknown>)[name]).toBeUndefined();
    }
    expect(Object.keys(ledger).sort()).toEqual(["MOVEMENTS_KEY", "ledgerRepo", "useAppendMovements", "useBalances", "useMovements"]);
  });
});

describe("ledger hooks", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
  );

  it("useBalances sums by filter and refreshes after an append", async () => {
    const { result } = renderHook(() => ({ bal: useBalances({ skuId: "sku-hook" }), add: useAppendMovements() }), { wrapper });
    await waitFor(() => expect(result.current.bal.data).toEqual([]));
    await act(() => result.current.add.mutateAsync([mv({ skuId: "sku-hook", qty: 7 })]));
    await waitFor(() => expect(result.current.bal.data?.[0]).toMatchObject({ skuId: "sku-hook", qty: 7 }));
  });

  it("useMovements filters and lists newest first", async () => {
    await ledgerRepo.append([mv({ skuId: "sku-m", at: "2026-12-01T00:00:00.000Z" }), mv({ skuId: "sku-m", at: "2026-12-05T00:00:00.000Z" })]);
    const { result } = renderHook(() => useMovements({ skuId: "sku-m" }), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(result.current.data?.map((m) => m.at)).toEqual(["2026-12-05T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
  });
});
