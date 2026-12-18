// E3.2 edges: locations store v3 (section 3.4), old v2 rows, companyHooks export.
import { LocationSchema } from "@enzi/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { companyHooks, locationRepo } from "@/src/modules/buying/masters";

import locations from "./locations.json";

beforeEach(() => localStorage.clear());

describe("E3.2 seed edges", () => {
  it("the locations repo saves under enzi:v3:locations, never v2", async () => {
    await locationRepo.update("loc-hq", { city: "Navi Mumbai" });
    expect(localStorage.getItem("enzi:v3:locations")).not.toBeNull();
    expect(localStorage.getItem("enzi:v2:locations")).toBeNull();
    expect((await locationRepo.get("loc-hq"))?.state).toBe("MH");
  });

  it("a saved v2 store is ignored: the repo reseeds with state and PIN", async () => {
    const v2 = locations.map(({ state: _s, pin: _p, ...l }) => ({ ...l, name: "Old " + l.name, createdAt: "x", updatedAt: "x" }));
    localStorage.setItem("enzi:v2:locations", JSON.stringify(v2));
    const hq = await locationRepo.get("loc-hq");
    expect([hq?.name.startsWith("Old "), hq?.state, hq?.pin]).toEqual([false, "MH", "400051"]);
  });

  it("an old v2 row without state or PIN still parses", () => {
    const { state: _s, pin: _p, ...old } = locations.find((l) => l.id === "loc-store-bandra")!;
    const r = LocationSchema.safeParse({ ...old, createdAt: "x", updatedAt: "x" });
    expect(r.success).toBe(true);
    expect(r.success && [r.data.state, r.data.pin]).toEqual([undefined, undefined]);
  });

  it("companyHooks is exported with the list and one hooks", () => {
    expect(typeof companyHooks.useList).toBe("function");
    expect(typeof companyHooks.useOne).toBe("function");
  });
});
