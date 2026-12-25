import { onHand } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { returnRepo, sendReturnNow } from "./data";

const ctx = { user: { id: "f", name: "Vik", role: "founder" as const }, at: "2026-12-10T09:00:00.000Z" };
const place = { skuId: "mat-twl-navy", locationId: "loc-test", ownerId: "co-in" };
const row = { skuId: "mat-twl-navy", state: "rejected" as const, lotId: "R-1", have: 50, qty: 40 };
const move = (qty: number, kind: "opening" | "supplier-return") => ({
  ...place, state: "rejected" as const, lotId: "R-1", qty, kind, refId: kind === "opening" ? "t" : "ret-grt-1", at: ctx.at, by: "x",
});

beforeEach(async () => {
  localStorage.clear();
  await returnRepo.update("ret-grt-1", { status: "raised" });
  await ledgerRepo.append([move(50, "opening")]);
});

describe("sendReturnNow", () => {
  it("takes the stock from the chosen roll once, even on a double click", async () => {
    const send = () => sendReturnNow("ret-grt-1", [row], "loc-test", ctx);
    const [a, b] = await Promise.all([send(), send()]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect(onHand((await ledgerRepo.list({ pageSize: 100_000 })).items, { ...place, lotId: "R-1" })).toBe(10);
    expect(await returnRepo.get("ret-grt-1")).toMatchObject({ status: "sent", sent: { locationId: "loc-test" } });
  });

  it("only completes the note when the stock already left", async () => {
    await ledgerRepo.append([move(-35, "supplier-return")]);
    const r = await sendReturnNow("ret-grt-1", [row], "loc-test", ctx);
    expect(r.ok && r.patch.lines[0]!.qty).toBe(35);
    expect(onHand((await ledgerRepo.list({ pageSize: 100_000 })).items, place)).toBe(15);
  });
});
