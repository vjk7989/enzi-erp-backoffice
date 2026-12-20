// E30.4 edges: useZodForm errors (stale clear, setErrors vs parse, array and root paths), transforms, output types, field and set.
import { act, renderHook } from "@testing-library/react";
import { z } from "zod";

import { useZodForm } from "./use-zod-form";

const nameSchema = z.object({ name: z.string().min(1, "Enter a name."), city: z.string().min(1, "Enter a city.") });

const run = <T,>(fn: () => T) => {
  let out!: T;
  act(() => {
    out = fn();
  });
  return out;
};

describe("useZodForm edges", () => {
  it("has no errors before the first parse", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "", city: "" }));
    expect(result.current.errors).toEqual({});
  });

  it("a second parse after one field is fixed drops that field's stale error and keeps the other", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "", city: "" }));
    run(() => result.current.parse());
    expect(result.current.errors).toEqual({ name: "Enter a name.", city: "Enter a city." });
    act(() => result.current.set("name", "Ann"));
    expect(run(() => result.current.parse())).toBeNull();
    expect(result.current.errors).toEqual({ city: "Enter a city." });
  });

  it("setErrors replaces the parse errors (no merge), and the next parse replaces setErrors' errors", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "", city: "Pune" }));
    run(() => result.current.parse());
    act(() => result.current.setErrors({ city: "Taken." }));
    expect(result.current.errors).toEqual({ city: "Taken." });
    run(() => result.current.parse());
    expect(result.current.errors).toEqual({ name: "Enter a name." });
  });

  it("a successful parse clears an error set by setErrors", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "Ann", city: "Pune" }));
    act(() => result.current.setErrors({ name: "Taken." }));
    expect(run(() => result.current.parse())).toEqual({ name: "Ann", city: "Pune" });
    expect(result.current.errors).toEqual({});
  });

  it("a trimming transform runs before parsing; whitespace-only fails, values keep the raw text", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "   ", city: " Pune " }));
    const trim = (v: { name: string; city: string }) => ({ name: v.name.trim(), city: v.city.trim() });
    expect(run(() => result.current.parse(trim))).toBeNull();
    expect(result.current.errors).toEqual({ name: "Enter a name." });
    expect(result.current.values).toEqual({ name: "   ", city: " Pune " });
    act(() => result.current.set("name", "  Ann "));
    expect(run(() => result.current.parse(trim))).toEqual({ name: "Ann", city: "Pune" });
  });

  it("returns the schema's output type: coerce turns text into a number, default fills a missing key", () => {
    const schema = z.object({ qty: z.coerce.number().min(1, "Qty starts at 1"), unit: z.string().default("pcs") });
    const { result } = renderHook(() => useZodForm(schema, { qty: "3" }));
    expect(run(() => result.current.parse())).toEqual({ qty: 3, unit: "pcs" });
    act(() => result.current.set("qty", "0"));
    expect(run(() => result.current.parse())).toBeNull();
    expect(result.current.errors).toEqual({ qty: "Qty starts at 1" });
  });

  it("keys array issues by dotted path (lines.0.qty) and keeps only the first message per path", () => {
    const schema = z.object({
      lines: z.array(z.object({ qty: z.number().min(1, "Qty starts at 1").max(0, "Second rule") })),
    });
    const { result } = renderHook(() => useZodForm(schema, { lines: [{ qty: 0 }, { qty: 5 }] }));
    run(() => result.current.parse());
    expect(result.current.errors["lines.0.qty"]).toBe("Qty starts at 1");
    expect(result.current.errors["lines.1.qty"]).toBe("Second rule");
    expect(result.current.errors).not.toHaveProperty("lines");
  });

  it("a root-level refine issue (empty path) is keyed by the empty string", () => {
    const schema = z.object({ a: z.string(), b: z.string() }).refine((v) => v.a !== v.b, "A and B must differ.");
    const { result } = renderHook(() => useZodForm(schema, { a: "x", b: "x" }));
    expect(run(() => result.current.parse())).toBeNull();
    expect(result.current.errors).toEqual({ "": "A and B must differ." });
  });

  it("field onChange takes an input event, a raw value, a raw false and a raw null", () => {
    const { result } = renderHook(() =>
      useZodForm(z.object({}), { name: "", on: true as boolean, tags: ["a"] as string[], note: "x" as string | null }),
    );
    act(() => result.current.field("name").onChange({ target: { value: "Bo" } } as never));
    expect(result.current.values.name).toBe("Bo");
    act(() => result.current.field("on").onChange(false));
    expect(result.current.values.on).toBe(false);
    act(() => result.current.field("tags").onChange(["b", "c"]));
    expect(result.current.values.tags).toEqual(["b", "c"]);
    act(() => result.current.field("note").onChange(null));
    expect(result.current.values.note).toBeNull();
  });

  it("set does not mutate the initial object and leaves the other keys alone", () => {
    const initial = { name: "", city: "Pune" };
    const { result } = renderHook(() => useZodForm(nameSchema, initial));
    act(() => result.current.set("name", "Ann"));
    expect(initial).toEqual({ name: "", city: "Pune" });
    expect(result.current.values).toEqual({ name: "Ann", city: "Pune" });
    expect(result.current.values).not.toBe(initial);
  });

  it("two sets in one act both land (functional update, not a stale snapshot)", () => {
    const { result } = renderHook(() => useZodForm(nameSchema, { name: "", city: "" }));
    act(() => {
      result.current.set("name", "Ann");
      result.current.set("city", "Pune");
    });
    expect(result.current.values).toEqual({ name: "Ann", city: "Pune" });
  });
});
