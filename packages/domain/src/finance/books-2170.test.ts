import { describe, expect, it } from "vitest";
import { account } from "./books";

describe("account 2170", () => {
  it("is TDS payable, a credit-normal tax liability", () => {
    expect(account("2170")).toEqual({ code: "2170", name: "TDS payable", type: "liability", subType: "tax", normal: "credit" });
  });
});
