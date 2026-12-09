import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Button, buttonVariants } from "./button";

const VARIANTS = ["default", "destructive", "outline", "secondary", "ghost", "link"] as const;
const SIZES = ["default", "sm", "lg", "icon"] as const;

// Hard-coded palette colors, hex, rgb()/hsl() literals.
const HARDCODED_COLOR =
  /\b(?:bg|text|border|ring|fill|stroke|outline|shadow|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b|#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

describe("Button edge cases", () => {
  it("defaults to the default variant and size when none given", () => {
    render(<Button>Save</Button>);
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn).toHaveClass("bg-primary", "text-primary-foreground", "h-9", "px-4");
  });

  it("explicit undefined variant/size falls back to defaults", () => {
    render(
      <Button variant={undefined} size={undefined}>
        Save
      </Button>,
    );
    expect(screen.getByRole("button")).toHaveClass("bg-primary", "h-9");
  });

  it("unknown variant falls back to the default variant", () => {
    // Runtime value outside the typed union (e.g. from untyped JSON / CMS).
    const bogus = "bogus" as unknown as "default";
    render(<Button variant={bogus}>Save</Button>);
    expect(screen.getByRole("button")).toHaveClass("bg-primary", "text-primary-foreground");
  });

  it.each(VARIANTS)("variant %s renders a button with its token classes", (variant) => {
    render(<Button variant={variant}>V</Button>);
    const cls = screen.getByRole("button").className;
    expect(cls).toBe(buttonVariants({ variant }));
  });

  it("each variant produces a distinct class string", () => {
    const set = new Set(VARIANTS.map((variant) => buttonVariants({ variant })));
    expect(set.size).toBe(VARIANTS.length);
  });

  it.each([
    ["destructive", "bg-destructive"],
    ["outline", "border"],
    ["secondary", "bg-secondary"],
    ["ghost", "hover:bg-accent"],
    ["link", "underline-offset-4"],
  ] as const)("variant %s includes %s", (variant, expected) => {
    render(<Button variant={variant}>V</Button>);
    expect(screen.getByRole("button")).toHaveClass(expected);
  });

  it.each([
    ["sm", "h-8"],
    ["lg", "h-10"],
    ["icon", "size-9"],
    ["default", "h-9"],
  ] as const)("size %s includes %s", (size, expected) => {
    render(<Button size={size}>S</Button>);
    expect(screen.getByRole("button")).toHaveClass(expected);
  });

  it("uses only token-based colors across every variant x size", () => {
    for (const variant of VARIANTS) {
      for (const size of SIZES) {
        expect(buttonVariants({ variant, size })).not.toMatch(HARDCODED_COLOR);
      }
    }
  });

  it("hard-coded color detector itself catches bad classes (sanity)", () => {
    expect("bg-blue-500").toMatch(HARDCODED_COLOR);
    expect("text-[#ff0000]").toMatch(HARDCODED_COLOR);
    expect("bg-[rgb(1,2,3)]").toMatch(HARDCODED_COLOR);
    expect("bg-primary text-primary-foreground").not.toMatch(HARDCODED_COLOR);
  });

  it("className overrides a conflicting variant class", () => {
    render(<Button className="bg-secondary">X</Button>);
    const btn = screen.getByRole("button");
    expect(btn).toHaveClass("bg-secondary");
    expect(btn).not.toHaveClass("bg-primary");
  });

  it("className overrides a conflicting size class", () => {
    render(
      <Button size="sm" className="h-12 px-8">
        X
      </Button>,
    );
    const btn = screen.getByRole("button");
    expect(btn).toHaveClass("h-12", "px-8");
    expect(btn).not.toHaveClass("h-8");
    expect(btn).not.toHaveClass("px-3");
  });

  it("className adds non-conflicting classes while keeping variant classes", () => {
    render(<Button className="mt-4">X</Button>);
    expect(screen.getByRole("button")).toHaveClass("mt-4", "bg-primary");
  });

  it.each([undefined, ""])("empty className (%j) keeps default classes", (className) => {
    render(<Button className={className}>X</Button>);
    expect(screen.getByRole("button").className).toBe(buttonVariants());
  });

  it("forwards type, aria-* and data-* attributes", () => {
    render(
      <Button type="submit" aria-label="Send form" aria-busy="true" data-testid="b">
        Go
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Send form" });
    expect(btn).toHaveAttribute("type", "submit");
    expect(btn).toHaveAttribute("aria-busy", "true");
    expect(btn).toHaveAttribute("data-testid", "b");
    expect(btn).toHaveAttribute("data-slot", "button");
  });

  it("fires onClick when enabled", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("disabled: is disabled and click does not fire", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    );
    const btn = screen.getByRole("button");
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
    expect(btn).toHaveClass("disabled:pointer-events-none", "disabled:opacity-50");
  });

  it("forwards ref to the underlying button element", () => {
    const ref = React.createRef<HTMLButtonElement>();
    render(<Button ref={ref}>R</Button>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it("renders with empty children", () => {
    render(<Button aria-label="empty" />);
    const btn = screen.getByRole("button", { name: "empty" });
    expect(btn).toBeEmptyDOMElement();
  });

  describe("asChild", () => {
    it("renders the child <a> instead of a <button>", () => {
      render(
        <Button asChild>
          <a href="/x">Go</a>
        </Button>,
      );
      expect(screen.queryByRole("button")).toBeNull();
      const link = screen.getByRole("link", { name: "Go" });
      expect(link.tagName).toBe("A");
      expect(link).toHaveAttribute("href", "/x");
    });

    it("applies variant classes and data-slot to the child", () => {
      render(
        <Button asChild variant="outline" size="lg">
          <a href="/x">Go</a>
        </Button>,
      );
      const link = screen.getByRole("link");
      expect(link).toHaveClass("border", "bg-background", "h-10");
      expect(link).toHaveAttribute("data-slot", "button");
    });

    it("merges the child's own className with button classes", () => {
      render(
        <Button asChild>
          <a href="/x" className="child-cls">
            Go
          </a>
        </Button>,
      );
      expect(screen.getByRole("link")).toHaveClass("child-cls", "bg-primary");
    });

    it("works with a non-interactive child (span)", () => {
      render(
        <Button asChild>
          <span data-testid="s">Txt</span>
        </Button>,
      );
      const el = screen.getByTestId("s");
      expect(el.tagName).toBe("SPAN");
      expect(el).toHaveClass("inline-flex");
      expect(screen.queryByRole("button")).toBeNull();
    });

    it("composes onClick handlers of Button and child", () => {
      const parent = vi.fn();
      const child = vi.fn();
      render(
        <Button asChild onClick={parent}>
          <a href="#" onClick={child}>
            Go
          </a>
        </Button>,
      );
      fireEvent.click(screen.getByRole("link"));
      expect(child).toHaveBeenCalledTimes(1);
      expect(parent).toHaveBeenCalledTimes(1);
    });

    it("forwards ref to the child element", () => {
      const ref = React.createRef<HTMLButtonElement>();
      render(
        <Button asChild ref={ref}>
          <a href="/x">Go</a>
        </Button>,
      );
      expect(ref.current).toBeInstanceOf(HTMLAnchorElement);
    });
  });
});
