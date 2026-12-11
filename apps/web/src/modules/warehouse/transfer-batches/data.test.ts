import { beforeEach, describe, expect, it } from "vitest";
import { transferRepo } from "../../stock/transfers/data";
import { transferBatchRepo } from "./data";

describe("transfer batches", () => {
  beforeEach(() => localStorage.clear());
  it("starts empty and stores a batch", async () => {
    expect((await transferBatchRepo.list()).total).toBe(0);
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    expect((await transferBatchRepo.list()).total).toBe(1);
    expect(localStorage.getItem("enzi:v1:transfer-batches")).not.toBeNull();
  });
  it("the requested seed adds one transfer per store, all from Bhiwandi", async () => {
    const all = (await transferRepo.list({ pageSize: 100 })).items;
    const added = all.filter((t) => ["TR-000005", "TR-000006", "TR-000007", "TR-000008"].includes(t.number));
    expect(added.map((t) => t.status)).toEqual(["requested", "requested", "requested", "requested"]);
    expect(new Set(added.map((t) => t.toLocationId)).size).toBe(4);
    expect(added.every((t) => t.fromLocationId === "loc-bhiwandi")).toBe(true);
  });
});
