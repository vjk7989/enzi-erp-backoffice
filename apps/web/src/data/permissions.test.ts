import { USER_ROLES } from "@enzi/domain";
import { describe, expect, it } from "vitest";
import { can, type Action } from "./permissions";

const allowed = (a: Action) => USER_ROLES.filter((role) => can({ role }, a));

describe("can", () => {
  it("sourcing and founder raise a PO", () => expect(allowed("po.raise").sort()).toEqual(["founder", "sourcing"]));
  it("only the founder changes price", () => expect(allowed("po.changePrice")).toEqual(["founder"]));
  it("designer and founder approve a sample", () =>
    expect(allowed("sample.approve").sort()).toEqual(["designer", "founder"]));
  it("warehouse cannot adjust stock; head office can", () => {
    expect(can({ role: "warehouse" }, "stock.adjust")).toBe(false);
    expect(can({ role: "finance" }, "stock.adjust")).toBe(true);
  });
  it("denies when there is no user", () => expect(can(undefined, "po.raise")).toBe(false));
});
