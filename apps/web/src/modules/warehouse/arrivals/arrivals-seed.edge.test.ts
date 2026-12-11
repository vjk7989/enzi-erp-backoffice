// S4.2.6 edges: the arrivals seed (plan S4.2.6 AC "seed 3 arrivals, one with documents missing"; accepted spec ARR-000001..3).
import { ArrivalSchema, missingDocuments } from "@enzi/domain/warehouse/arrival";
import { canReceive, lineRemaining } from "@enzi/domain/procurement/purchase-order";
import { beforeEach, describe, expect, it } from "vitest";
import seed from "@/src/data/seed/warehouse/arrivals.json";
import poSeed from "@/src/data/seed/buying/purchase-orders.json";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { arrivalRepo } from "./data";

beforeEach(() => localStorage.clear());

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

describe("arrivals seed", () => {
  it("every row parses with ArrivalSchema", () => {
    for (const r of seed) expect(ArrivalSchema.safeParse({ ...r, ...stamp }).success, r.id).toBe(true);
  });

  it("has exactly ARR-000001..000003 with unique ids and numbers", () => {
    expect(seed.map((r) => r.number)).toEqual(["ARR-000001", "ARR-000002", "ARR-000003"]);
    expect(new Set(seed.map((r) => r.id)).size).toBe(3);
    for (const r of seed) expect(r.id.startsWith("arr-")).toBe(true);
  });

  it("each seed order exists and can still receive goods", () => {
    for (const r of seed) {
      const po = poSeed.find((p) => p.id === r.poId);
      expect(po, r.poId).toBeDefined();
      expect(canReceive(po as never), r.poId).toBe(true);
      expect((po!.lines as never[]).some((l) => lineRemaining(l) > 0), r.poId).toBe(true);
    }
  });

  it("orders and missing documents match the spec", () => {
    const by = Object.fromEntries(seed.map((r) => [r.number, r]));
    expect(by["ARR-000001"].poId).toBe("po-in-000211");
    expect(missingDocuments(by["ARR-000001"])).toEqual(["Certificate of origin", "Inspection certificate"]);
    expect(by["ARR-000002"].poId).toBe("po-in-000213");
    expect(missingDocuments(by["ARR-000002"])).toEqual([]);
    expect(by["ARR-000003"].poId).toBe("po-in-000208");
    expect(missingDocuments(by["ARR-000003"])).toEqual(["Insurance certificate"]);
  });

  it("seed orders are shipped, shipped and partly-received", () => {
    const status = (id: string) => poSeed.find((p) => p.id === id)!.status;
    expect(seed.map((r) => status(r.poId))).toEqual(["shipped", "shipped", "partly-received"]);
  });

  it("arrival dates are plain local dates (YYYY-MM-DD)", () => {
    for (const r of seed) expect(r.arrivedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("arrivalRepo", () => {
  it("is stored under enzi:v1:arrivals and new ids start with arr-", async () => {
    const made = await arrivalRepo.create({
      number: "ARR-000004",
      poId: "po-in-000211",
      arrivedAt: "2026-12-11",
      vehicleNo: "V",
      carrier: "C",
      lrAwbNo: "L",
      cartons: 1,
      documents: seed[1].documents,
    } as never);
    expect(made.id).toMatch(/^arr-/);
    expect(localStorage.getItem("enzi:v1:arrivals")).toContain(made.id);
  });

  it("loads the 3 seeded rows from an empty store", async () => {
    expect((await arrivalRepo.list({ pageSize: 100 })).total).toBe(3);
  });

  it("the seed orders exist in the PO repository too", async () => {
    for (const r of seed) expect(await poRepo.get(r.poId), r.poId).toBeTruthy();
  });
});
