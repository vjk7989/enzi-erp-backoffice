// S4.1.2 edges: the keyboard-wedge scan field (ADR-035 #5).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";

import { ScanField } from "./scan-field";

// Same palette check as button.edge.test.tsx: hard-coded palette colours, hex, rgb()/hsl() literals.
const HARDCODED_COLOR =
  /\b(?:bg|text|border|ring|fill|stroke|outline|shadow|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b|#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|-\[/;

const setup = (props: Partial<React.ComponentProps<typeof ScanField>> = {}) => {
  const onScan = vi.fn();
  const view = render(<ScanField label="Scan a SKU" onScan={onScan} {...props} />);
  return { ...view, onScan, input: screen.getByRole("textbox", { name: props.label ?? "Scan a SKU" }) as HTMLInputElement };
};
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const enter = (input: HTMLInputElement, init: KeyboardEventInit = {}) => fireEvent.keyDown(input, { key: "Enter", ...init });

describe("ScanField: commit", () => {
  it.each([
    ["spaces only", "    "],
    ["a tab only", "\t"],
    ["tabs, spaces and a newline", " \t \n "],
    ["a non-breaking space", " "],
  ])("Enter on %s commits nothing", (_, blank) => {
    const { onScan, input } = setup();
    type(input, blank);
    enter(input);
    expect(onScan).not.toHaveBeenCalled();
  });

  it("Enter on whitespace clears the field without committing", () => {
    const { input } = setup();
    type(input, "   ");
    enter(input);
    expect(input.value).toBe("");
  });

  it("leading and trailing tabs are trimmed; inner spaces stay", () => {
    const { onScan, input } = setup();
    type(input, "\t\tSKU 1-M\t");
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith("SKU 1-M");
    expect(input.value).toBe("");
  });

  it("a one-character code is committed", () => {
    const { onScan, input } = setup();
    type(input, "7");
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith("7");
  });

  it("a fast double Enter commits the value once", () => {
    const { onScan, input } = setup();
    type(input, "SKU-1");
    enter(input);
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith("SKU-1");
    expect(input.value).toBe("");
  });

  it("the same code scanned twice in a row commits twice (a second piece is a real scan)", () => {
    const { onScan, input } = setup();
    for (let i = 0; i < 2; i++) {
      type(input, "SKU-1");
      enter(input);
    }
    expect(onScan.mock.calls).toEqual([["SKU-1"], ["SKU-1"]]);
  });

  it("scanner-style input: characters typed fast, then Enter, commits the whole code once", () => {
    const { onScan, input } = setup();
    const code = "ENZ-TEE-BLK-M-000123";
    for (let i = 1; i <= code.length; i++) type(input, code.slice(0, i));
    expect(onScan).not.toHaveBeenCalled();
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith(code);
    expect(input.value).toBe("");
  });

  it("two scans back to back each commit their own code", () => {
    const { onScan, input } = setup();
    type(input, "BIN-A-01-01");
    enter(input);
    type(input, "SKU-9");
    enter(input);
    expect(onScan.mock.calls).toEqual([["BIN-A-01-01"], ["SKU-9"]]);
  });

  it.each(["a", "Tab", "Escape", " ", "Return"])("the key %j does not commit", (key) => {
    const { onScan, input } = setup();
    type(input, "SKU-1");
    fireEvent.keyDown(input, { key });
    expect(onScan).not.toHaveBeenCalled();
    expect(input.value).toBe("SKU-1");
  });

  it("Enter's default is prevented, even on a blank field (a scanner Enter never submits a surrounding form)", () => {
    const { input } = setup();
    expect(enter(input)).toBe(false);
    type(input, "SKU-1");
    expect(enter(input)).toBe(false);
  });

  it("Enter during IME composition is ignored: nothing commits and the text stays; the next Enter commits", () => {
    const { onScan, input } = setup();
    type(input, "かな");
    enter(input, { isComposing: true });
    expect(onScan).not.toHaveBeenCalled();
    expect(input.value).toBe("かな");
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith("かな");
    expect(input.value).toBe("");
  });

  it("when onScan throws, the field is still cleared", () => {
    const swallow = (e: ErrorEvent) => e.preventDefault();
    window.addEventListener("error", swallow);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const onScan = vi.fn(() => {
        throw new Error("boom");
      });
      render(<ScanField label="Scan a SKU" onScan={onScan} />);
      const input = screen.getByRole("textbox", { name: "Scan a SKU" }) as HTMLInputElement;
      type(input, "SKU-1");
      try {
        enter(input);
      } catch {
        // some environments rethrow the handler error; the field state is what matters here
      }
      expect(onScan).toHaveBeenCalledExactlyOnceWith("SKU-1");
      expect(input.value).toBe("");
    } finally {
      window.removeEventListener("error", swallow);
      spy.mockRestore();
    }
  });

  it("records: two Enters batched before React re-renders both see the old value", () => {
    const { onScan, input } = setup();
    type(input, "SKU-1");
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    // Recorded, not required: browsers flush discrete events between keydowns, so this batching is test-only.
    expect(onScan.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(onScan.mock.calls.every(([c]) => c === "SKU-1")).toBe(true);
  });
});

describe("ScanField: focus and label", () => {
  it("focus stays in the field after a commit, ready for the next scan", () => {
    const { input } = setup();
    expect(input).toHaveFocus();
    type(input, "SKU-1");
    enter(input);
    expect(input).toHaveFocus();
  });

  it("focus stays in the field when an error banner appears", () => {
    const { input, rerender, onScan } = setup();
    type(input, "BAD");
    enter(input);
    rerender(<ScanField label="Scan a SKU" onScan={onScan} tone="error" message="Unknown code BAD" />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it("the input's accessible name is the label, it is a text input and the browser does not autocomplete it", () => {
    const { input } = setup({ label: "Scan bin & SKU" });
    expect(screen.getByRole("textbox", { name: "Scan bin & SKU" })).toBe(input);
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("autocomplete", "off");
  });

  it("with two fields on a page only the last one rendered keeps focus and each has its own name", () => {
    render(
      <>
        <ScanField label="Scan bin" onScan={() => {}} />
        <ScanField label="Scan SKU" onScan={() => {}} />
      </>,
    );
    expect(screen.getByRole("textbox", { name: "Scan bin" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Scan SKU" })).toHaveFocus();
  });
});

describe("ScanField: error tone", () => {
  it("appears with tone error, marks the input invalid, and clears when the tone goes back", () => {
    const { input, rerender, onScan } = setup();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input).not.toHaveAttribute("aria-invalid");
    rerender(<ScanField label="Scan a SKU" onScan={onScan} tone="error" message="Not on this transfer" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Not on this transfer");
    expect(input).toHaveAttribute("aria-invalid", "true");
    rerender(<ScanField label="Scan a SKU" onScan={onScan} tone="default" message="Not on this transfer" />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("a new message replaces the old one in the same single banner", () => {
    const { rerender, onScan } = setup({ tone: "error", message: "First" });
    rerender(<ScanField label="Scan a SKU" onScan={onScan} tone="error" message="Second" />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Second");
  });

  it.each([
    ["no message", undefined],
    ["an empty message", ""],
  ])("tone error with %s shows no banner but still marks the input invalid", (_, message) => {
    const { input } = setup({ tone: "error", message });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("the field still commits while the error banner shows", () => {
    const { input, onScan } = setup({ tone: "error", message: "Unknown code" });
    type(input, "SKU-2");
    enter(input);
    expect(onScan).toHaveBeenCalledExactlyOnceWith("SKU-2");
  });
});

describe("ScanField: tokens only", () => {
  it("every rendered class (input, wrapper, banner) uses token classes, no raw colours or arbitrary values", () => {
    const { container } = setup({ tone: "error", message: "Unknown code" });
    const classes = [...container.querySelectorAll("*")].flatMap((el) => (el.getAttribute("class") ?? "").split(/\s+/)).filter(Boolean);
    expect(classes.length).toBeGreaterThan(5);
    for (const c of classes) expect(c, c).not.toMatch(HARDCODED_COLOR);
    expect(screen.getByRole("alert").className).toMatch(/\bbg-destructive\b/);
    expect(screen.getByRole("alert").className).toMatch(/\btext-destructive-foreground\b/);
  });

  it("the source has no inline style and no raw colour literal", () => {
    const src = readFileSync(join(__dirname, "scan-field.tsx"), "utf8");
    expect(src).not.toMatch(/style=\{/);
    expect(src).not.toMatch(HARDCODED_COLOR);
  });

  it("a caller's className lands on the wrapper and does not replace the field styles", () => {
    const { container, input } = setup({ className: "mt-4" });
    expect(container.firstElementChild).toHaveClass("mt-4", "flex");
    expect(input).toHaveClass("h-14", "font-mono");
  });

  it("is exported from the package index", async () => {
    const index = await import("../index");
    expect(index.ScanField).toBe(ScanField);
  });
});
