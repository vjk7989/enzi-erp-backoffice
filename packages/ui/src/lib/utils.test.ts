import { cn } from "./utils";

describe("cn", () => {
  it("joins plain classes (clsx)", () => {
    expect(cn("a", "b")).toBe("a b");
  });

  it("supports clsx object and array syntax", () => {
    expect(cn("a", { b: true, c: false }, ["d", ["e"]])).toBe("a b d e");
  });

  it("later Tailwind class wins on conflict", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("bg-primary", "bg-secondary")).toBe("bg-secondary");
    expect(cn("text-sm", "text-lg")).toBe("text-lg");
  });

  it("keeps non-conflicting classes and order of survivors", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });

  it("resolves conflicts between shorthand and longhand (p vs px)", () => {
    expect(cn("px-2", "p-4")).toBe("p-4");
  });

  it("ignores falsy values", () => {
    expect(cn("a", false, null, undefined, 0, "", "b")).toBe("a b");
  });

  it("returns empty string for no input", () => {
    expect(cn()).toBe("");
  });

  it("returns empty string for only falsy input", () => {
    expect(cn(undefined, null, false, "")).toBe("");
  });

  it("collapses extra whitespace", () => {
    expect(cn("  a   b  ", " c ")).toBe("a b c");
  });

  it("falsy conditional does not remove an earlier conflicting class", () => {
    const active = false;
    expect(cn("bg-primary", active && "bg-destructive")).toBe("bg-primary");
  });
});
