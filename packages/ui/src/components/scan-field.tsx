"use client";

import * as React from "react";

import { cn } from "../lib/utils";
import { inputStyles } from "./input";

type ScanFieldProps = {
  /** Accessible name of the input. */
  label: string;
  /** Called with the trimmed code when Enter is pressed; blank input is ignored. */
  onScan: (code: string) => void;
  tone?: "default" | "error";
  /** Shown in a banner when `tone` is "error". */
  message?: string;
  className?: string;
};

/** A keyboard-wedge scan field: a scanner types the code and presses Enter. */
export function ScanField({ label, onScan, tone = "default", message, className }: ScanFieldProps) {
  const [value, setValue] = React.useState("");
  const error = tone === "error";

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <input
        type="text"
        aria-label={label}
        aria-invalid={error || undefined}
        placeholder={label}
        autoFocus
        autoComplete="off"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          const code = value.trim();
          setValue("");
          if (code) onScan(code);
        }}
        className={cn(inputStyles, "h-14 font-mono text-lg")}
      />
      {error && message && (
        <p role="alert" className="rounded-sm bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
