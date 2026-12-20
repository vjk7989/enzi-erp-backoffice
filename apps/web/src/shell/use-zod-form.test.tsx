import { act, renderHook } from "@testing-library/react";
import { z } from "zod";

import { useZodForm } from "./use-zod-form";

const schema = z.object({
  name: z.string().min(1, "Enter a name."),
  qty: z.number().min(1, "Qty starts at 1"),
  address: z.object({ city: z.string().min(1, "Enter a city.") }),
});
const initial = { name: "", qty: "", city: "" };
const toInput = (v: typeof initial) => ({ name: v.name.trim(), qty: Number(v.qty), address: { city: v.city } });

describe("useZodForm", () => {
  it("sets a value", () => {
    const { result } = renderHook(() => useZodForm(schema, initial));
    act(() => result.current.set("name", "Ann"));
    expect(result.current.values.name).toBe("Ann");
  });

  it("field gives the value and an onChange that takes an event or a plain value", () => {
    const { result } = renderHook(() => useZodForm(schema, initial));
    act(() => result.current.field("name").onChange({ target: { value: "Bo" } } as never));
    expect(result.current.field("name").value).toBe("Bo");
    act(() => result.current.field("name").onChange("Cy"));
    expect(result.current.field("name").value).toBe("Cy");
  });

  it("parse failure returns null, keeps the values and keys the first message per path", () => {
    const { result } = renderHook(() => useZodForm(schema, initial));
    act(() => result.current.set("qty", "5"));
    let out: unknown;
    act(() => {
      out = result.current.parse(toInput);
    });
    expect(out).toBeNull();
    expect(result.current.values.qty).toBe("5");
    expect(result.current.errors).toEqual({ name: "Enter a name.", "address.city": "Enter a city." });
  });

  it("parse success returns the data and clears earlier errors", () => {
    const { result } = renderHook(() => useZodForm(schema, initial));
    act(() => void result.current.parse(toInput));
    expect(result.current.errors.name).toBe("Enter a name.");
    act(() => {
      result.current.set("name", " Ann ");
      result.current.set("qty", "2");
      result.current.set("city", "Pune");
    });
    let out: unknown;
    act(() => {
      out = result.current.parse(toInput);
    });
    expect(out).toEqual({ name: "Ann", qty: 2, address: { city: "Pune" } });
    expect(result.current.errors).toEqual({});
  });

  it("parses the raw values when there is no transform", () => {
    const flat = z.object({ name: z.string().min(1, "Enter a name.") });
    const { result } = renderHook(() => useZodForm(flat, { name: "" }));
    act(() => void result.current.parse());
    expect(result.current.errors).toEqual({ name: "Enter a name." });
  });

  it("setErrors lets a screen add its own error", () => {
    const { result } = renderHook(() => useZodForm(schema, initial));
    act(() => result.current.setErrors({ name: "Taken." }));
    expect(result.current.errors.name).toBe("Taken.");
  });
});
