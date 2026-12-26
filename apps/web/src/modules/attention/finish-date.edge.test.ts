// E34.4 edges: the "production late" reminder goes by the finish date in force and names it (R7, AC 4).
import type { ProductionOrder } from "@enzi/domain/production/order";
import { describe, expect, it } from "vitest";

import type { AttentionData } from "./engine";
import { makingItems } from "./making-items";

const done = (stage: string) => ({ stage, on: "2026-12-10", in: 10, good: 10, rejected: 0, done: true, note: "", by: "u", at: "t" }) as ProductionOrder["reports"][number];
const revision = (exFactory: string, from: string) => ({ exFactory, from, reason: "material-delay" as const, by: "Aditi", at: "t" });
/** Every stage is done; only the finish date (28 Dec) can be late. */
const order = (over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id: "prd1", number: "PRD-000009", poId: "po1", poLineId: "l1", styleId: "sty-x", colourCode: "ember", techPackId: "tp1", techPackVersion: 1, fabricBy: "enzi",
  sizeRatio: [{ size: "M", qty: 10 }], plan: { cut: "2026-12-07", stitch: "2026-12-18", finish: "2026-12-21", pack: "2026-12-25", final: "2026-12-26", exFactory: "2026-12-28" },
  reports: ["cut", "stitch", "finish", "pack"].map(done), lateReasons: {}, status: "in-production", history: [], createdAt: "", updatedAt: "", ...over,
});
const items = (o: ProductionOrder, today: string) =>
  makingItems(
    { pos: [], users: [{ id: "usr-s", role: "sourcing", name: "S" }], techPacks: [], productionOrders: [o], inspections: [], locationName: (id: string) => id } as unknown as AttentionData,
    today,
  ).filter((i) => i.kind === "production-late");

describe("edge: reminder after a new finish date", () => {
  const revised = order({ revisions: [revision("2027-01-20", "2026-12-28"), revision("2027-01-06", "2027-01-20")] });

  it("is quiet until the date in force has passed, then names the last one and is critical", () => {
    expect(items(revised, "2027-01-02")).toEqual([]);
    expect(items(revised, "2027-01-06")).toEqual([]);
    const [i, ...rest] = items(revised, "2027-01-07");
    expect(rest).toEqual([]);
    expect(i).toMatchObject({ severity: "critical", detail: "Late: Ex-factory · New finish date 6 Jan" });
    expect(i!.dueAt).toContain("2027-01-06");
  });

  it("a stage late before the new date stays a warning and names the new date after its reason", () => {
    const o = { ...revised, reports: [done("cut")], lateReasons: { stitch: { reason: "transport" as const, by: "S", at: "t" } } };
    expect(items(o, "2026-12-19")[0]).toMatchObject({ severity: "warning", detail: "Late: Stitch · Stitch: Transport · New finish date 6 Jan" });
  });

  it.each([undefined, []])("without a new date (%j) the text is as before", (revisions) => {
    expect(items(order({ revisions }), "2026-12-28")).toEqual([]);
    expect(items(order({ revisions }), "2026-12-29")[0]).toMatchObject({ severity: "critical", detail: "Late: Ex-factory" });
  });
});
