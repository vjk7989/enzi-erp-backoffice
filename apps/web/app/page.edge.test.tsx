import { redirect } from "next/navigation";

import Home from "./page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

describe("Home page edge cases", () => {
  afterEach(() => vi.mocked(redirect).mockClear());

  it("redirects exactly once, to /today, with no redirect type override", () => {
    expect(() => Home()).toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(vi.mocked(redirect).mock.calls[0]).toEqual(["/today"]);
  });

  it("renders nothing when redirect throws (control flow stops)", () => {
    let out: unknown = "unset";
    try {
      out = Home();
    } catch {
      /* expected */
    }
    expect(out).toBe("unset");
  });
});
