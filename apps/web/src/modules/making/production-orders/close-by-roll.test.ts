import { issueMovements } from "@enzi/domain/procurement/work-order";
import { balances, stateChange } from "@enzi/domain/stock/ledger";

import { poRepo } from "../../buying/purchase-orders/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { writeOff } from "../wip/data";
import { closeOutOrder } from "./data";

const AT = "2026-12-13T10:00:00.000Z";
const ctx = { user: { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const }, at: AT };
const founder = { user: { id: "usr-sujith", name: "Sujith", role: "founder" as const }, at: AT };

/** Puts `qty` of a roll into the warehouse and issues it to the factory, as the issue dialog does. */
async function issueRoll(poId: string, materialId: string, qty: number) {
  const po = (await poRepo.get(poId))!;
  const lines = [{ materialId, qty, lotId: "R-1" }];
  const [, opening] = stateChange({ skuId: materialId, locationId: "loc-bhiwandi", lotId: "R-1", ownerId: "co-in", from: "held", to: "ready", qty, at: AT, by: "t", refId: "t" });
  const held = { ...opening, state: "held" as const };
  await ledgerRepo.append([{ ...held, kind: "opening" as const }]);
  await ledgerRepo.append(stateChange({ skuId: materialId, locationId: "loc-bhiwandi", lotId: "R-1", ownerId: "co-in", from: "held", to: "ready", qty, at: AT, by: "t", refId: "t" }));
  await ledgerRepo.append(issueMovements(po, lines, "loc-bhiwandi", "loc-kavya", "t", AT));
  await poRepo.update(po.id, { issues: [{ id: "iss-roll", lines, by: "t", at: AT }, ...(po.issues ?? [])] });
}

const atFactory = async (materialId: string) =>
  balances((await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items, { skuId: materialId, locationId: "loc-kavya" });

beforeEach(() => localStorage.clear());

describe("fabric issued by roll, through the real ledger check", () => {
  it("closes, taking the roll first and then loose material", async () => {
    await issueRoll("po-in-000225", "mat-try-charcoal", 30);
    const terry = "mat-try-charcoal";
    const rows = [
      { materialId: terry, lotId: "R-1", consumed: 30, wasted: 2 },
      { materialId: terry, consumed: 70 },
      { materialId: "mat-els-25", consumed: 0 },
      { materialId: "mat-drw-cot-140", consumed: 300 },
      { materialId: "mat-lbl-care", consumed: 0 },
    ];
    const r = await closeOutOrder("prd-000003", rows, ctx);
    expect(r.ok ? "ok" : r.error).toBe("ok");
    expect(await atFactory("mat-try-charcoal")).toEqual([expect.objectContaining({ qty: 400 })]);
  });

  it("is written off", async () => {
    await issueRoll("po-in-000224", "mat-jer-ember", 30);
    const r = await writeOff("prd-000001", { reason: "Style dropped", toLocationId: "loc-bhiwandi", back: [{ materialId: "mat-jer-ember", qty: 10 }] }, founder);
    expect(r.ok ? "ok" : r.error).toBe("ok");
    expect(await atFactory("mat-jer-ember")).toEqual([]);
  });
});

describe("a written-off roll brought back", () => {
  it("is loose and ready at our place, can be issued from there, and only what is written off leaves stock", async () => {
    const all = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const total = async () => (await all()).filter((m) => m.skuId === "mat-jer-ember").reduce((s, m) => s + m.qty, 0);
    const at = async () => balances(await all(), { skuId: "mat-jer-ember", locationId: "loc-bhiwandi" });
    const before = await at();
    await issueRoll("po-in-000224", "mat-jer-ember", 30);
    const held = await total();
    const r = await writeOff("prd-000001", { reason: "Style dropped", toLocationId: "loc-bhiwandi", back: [{ materialId: "mat-jer-ember", qty: 20 }] }, founder);
    expect(r.ok ? "ok" : r.error).toBe("ok");
    const loose = (rows: Awaited<ReturnType<typeof at>>) => rows.filter((b) => !b.lotId && b.state === "ready").reduce((s, b) => s + b.qty, 0);
    expect(loose(await at()) - loose(before)).toBe(20);
    expect((await at()).filter((b) => b.lotId)).toEqual([]);
    // 90 kg was at the factory: 20 came back and 70 was written off, and nothing else changed the quantity the books value.
    expect(await total()).toBe(held - 70);
    const po = (await poRepo.get("po-in-000224"))!;
    await ledgerRepo.append(issueMovements(po, [{ materialId: "mat-jer-ember", qty: 20 }], "loc-bhiwandi", "loc-kavya", "t", AT));
    expect(loose(await at())).toBe(loose(before));
  });
});
