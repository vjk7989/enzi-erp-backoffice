"use client";

import { useState, type ChangeEvent } from "react";
import type { z } from "zod";

/** Form state plus zod errors. Values take their types from `initialValues`. */
export function useZodForm<S extends z.ZodType, V extends Record<string, unknown>>(schema: S, initialValues: V) {
  const [values, setValues] = useState<V>(initialValues);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof V>(name: K, value: V[K]) => setValues((cur) => ({ ...cur, [name]: value }));

  /** Props for an `Input`: the value and an `onChange` that takes an event or a value. The error goes to `Field`. */
  const field = <K extends keyof V>(name: K) => ({
    value: values[name],
    onChange: (next: ChangeEvent<HTMLInputElement | HTMLTextAreaElement> | V[K]) =>
      set(name, (typeof next === "object" && next !== null && "target" in next ? next.target.value : next) as V[K]),
  });

  /** Validates (the transformed) values. Sets the errors; returns the parsed data, or null when invalid. */
  const parse = (transform?: (v: V) => unknown): z.output<S> | null => {
    const result = schema.safeParse(transform ? transform(values) : values);
    if (!result.success) {
      const next: Record<string, string> = {};
      for (const issue of result.error.issues) next[issue.path.join(".")] ??= issue.message;
      setErrors(next);
      return null;
    }
    setErrors({});
    return result.data;
  };

  return { values, set, field, errors, setErrors, parse };
}
