import { fireEvent, render, screen } from "@testing-library/react";

import { Button } from "./button";
import { Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./field";
import { Input } from "./input";
import { StatusPill } from "./status-pill";
import { STATUS_TONES, statusTone } from "./status-tones";

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

describe("Button edges (spec 5)", () => {
  const VARIANTS = ["primary", "outline", "ghost", "link", "destructive", "dark"] as const;
  const SIZES = [
    ["sm", "h-8"],
    ["default", "h-9"],
    ["lg", "h-10"],
  ] as const;

  it.each(VARIANTS)("variant %s renders an enabled button", (variant) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole("button", { name: "Go" })).toBeEnabled();
  });

  it("primary label is ink on orange (text-primary-foreground), dark is ink fill", () => {
    render(
      <>
        <Button variant="primary">P</Button>
        <Button variant="dark">D</Button>
        <Button variant="destructive">X</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "P" })).toHaveClass("bg-primary", "text-primary-foreground");
    expect(screen.getByRole("button", { name: "D" })).toHaveClass("bg-ink", "text-ink-foreground");
    const x = screen.getByRole("button", { name: "X" });
    expect(x).toHaveClass("text-destructive");
    expect(x.className).not.toMatch(/\bbg-destructive\b/);
  });

  it.each(SIZES)("size %s → %s (32/36/40 px)", (size, cls) => {
    render(<Button size={size}>S</Button>);
    expect(screen.getByRole("button", { name: "S" })).toHaveClass(cls);
  });

  it("loading: disabled, aria-busy, label kept, 14 px spinner hidden from AT", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(b).toHaveTextContent("Save");
    const svg = b.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("aria-hidden");
    expect(svg).toHaveClass("size-3.5");
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("loading overrides an explicit disabled={false}", () => {
    render(
      <Button loading disabled={false}>
        Save
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("not loading: no aria-busy and no spinner", () => {
    render(<Button>Save</Button>);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).not.toHaveAttribute("aria-busy");
    expect(b.querySelector("svg")).toBeNull();
  });

  it("toggling loading off restores the button", () => {
    const { rerender } = render(<Button loading>Save</Button>);
    rerender(<Button>Save</Button>);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toBeEnabled();
    expect(b).not.toHaveAttribute("aria-busy");
  });

  it("asChild renders the link with button classes", () => {
    render(
      <Button asChild variant="link">
        <a href="/plan">Plan a transfer</a>
      </Button>,
    );
    const a = screen.getByRole("link", { name: "Plan a transfer" });
    expect(a).toHaveAttribute("href", "/plan");
    expect(a).toHaveClass("text-primary-text");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("unknown size falls back to default (ADR-009)", () => {
    // @ts-expect-error unknown size on purpose
    render(<Button size="xl">S</Button>);
    expect(screen.getByRole("button", { name: "S" })).toHaveClass("h-9");
  });
});

describe("StatusPill / statusTone edges (ADR-009)", () => {
  it("unknown tone falls back to neutral", () => {
    // @ts-expect-error unknown tone on purpose
    render(<StatusPill tone="purple">Odd</StatusPill>);
    expect(screen.getByText("Odd")).toHaveClass("bg-status-neutral", "text-status-neutral-foreground");
  });

  it("prototype keys are not tones", () => {
    // @ts-expect-error prototype key on purpose
    render(<StatusPill tone="toString">Proto</StatusPill>);
    expect(screen.getByText("Proto")).toHaveClass("bg-status-neutral");
  });

  it("null tone falls back to neutral", () => {
    render(<StatusPill tone={null}>None</StatusPill>);
    expect(screen.getByText("None")).toHaveClass("bg-status-neutral");
  });

  it.each(STATUS_TONES.filter((t) => t !== "ink"))("tone %s uses its fill and text classes", (tone) => {
    render(<StatusPill tone={tone}>T</StatusPill>);
    expect(screen.getByText("T")).toHaveClass(`bg-status-${tone}`, `text-status-${tone}-foreground`);
  });

  it("ink tone uses ink fill and ink foreground", () => {
    render(<StatusPill tone="ink">Stride</StatusPill>);
    expect(screen.getByText("Stride")).toHaveClass("bg-ink", "text-ink-foreground");
  });

  it("statusTone: unknown, empty and prototype keys are neutral", () => {
    expect(statusTone("something new")).toBe("neutral");
    expect(statusTone("")).toBe("neutral");
    expect(statusTone("   ")).toBe("neutral");
    expect(statusTone("constructor")).toBe("neutral");
    expect(statusTone("__proto__")).toBe("neutral");
  });

  it("statusTone: case and surrounding spaces are ignored", () => {
    expect(statusTone("  Held ")).toBe("amber");
    expect(statusTone("ON THE WAY")).toBe("blue");
    expect(statusTone("Partly Received")).toBe("amber");
  });

  it("statusTone: spec 1.3 table", () => {
    expect(statusTone("passed")).toBe("green");
    expect(statusTone("urgent")).toBe("red");
    expect(statusTone("paid")).toBe("neutral");
    expect(statusTone("packed")).toBe("blue");
  });
});

describe("Field edges (spec 5 Form field, spec 8)", () => {
  it("label is associated with the control", () => {
    render(
      <Field label="Supplier" htmlFor="sup">
        <Input id="sup" />
      </Field>,
    );
    expect(screen.getByLabelText("Supplier")).toHaveAttribute("id", "sup");
  });

  it("error text is announced with role=alert and has a stable id", () => {
    render(
      <Field label="Qty" htmlFor="qty" error="Enter a number above 0.">
        <Input id="qty" aria-invalid aria-describedby="qty-error" />
      </Field>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Enter a number above 0.");
    expect(alert).toHaveAttribute("id", "qty-error");
    const input = screen.getByRole("textbox", { name: "Qty" });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Enter a number above 0.");
  });

  it("hint has the id <htmlFor>-hint", () => {
    render(
      <Field label="Qty" htmlFor="qty" hint="In metres.">
        <Input id="qty" aria-describedby="qty-hint" />
      </Field>,
    );
    expect(screen.getByRole("textbox", { name: "Qty" })).toHaveAccessibleDescription("In metres.");
  });

  it("no error: no alert rendered", () => {
    render(
      <Field label="Qty" htmlFor="qty">
        <Input id="qty" />
      </Field>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an error on Field marks its control invalid and describes it (border turns destructive)", () => {
    // Spec 5: "Errors: red text under the field ... and the border turns --destructive".
    // The border rule keys off aria-invalid, so Field must wire it when `error` is set.
    render(
      <Field label="Qty" htmlFor="qty" error="Enter a number above 0.">
        <Input id="qty" />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Qty" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Enter a number above 0.");
  });
});

describe("Select edges", () => {
  function Picker({ onValueChange }: { onValueChange: (v: string) => void }) {
    return (
      <Select onValueChange={onValueChange}>
        <SelectTrigger aria-label="Unit">
          <SelectValue placeholder="Choose a unit" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="m">m</SelectItem>
          <SelectItem value="kg">kg</SelectItem>
        </SelectContent>
      </Select>
    );
  }

  it("shows the placeholder before a choice", () => {
    render(<Picker onValueChange={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent("Choose a unit");
  });

  it("opens from the keyboard and selects an option", () => {
    const onValueChange = vi.fn();
    render(<Picker onValueChange={onValueChange} />);
    const trigger = screen.getByRole("combobox", { name: "Unit" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("option", { name: "kg" }), { key: "Enter" });
    expect(onValueChange).toHaveBeenCalledWith("kg");
    expect(trigger).toHaveTextContent("kg");
  });
});
