import { render, screen } from "@testing-library/react";

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";

const PARTS = [
  ["Card", Card, "card", "rounded-xl"],
  ["CardHeader", CardHeader, "card-header", "px-6"],
  ["CardTitle", CardTitle, "card-title", "font-semibold"],
  ["CardDescription", CardDescription, "card-description", "text-muted-foreground"],
  ["CardContent", CardContent, "card-content", "px-6"],
  ["CardFooter", CardFooter, "card-footer", "px-6"],
] as const;

describe("Card parts edge cases", () => {
  it.each(PARTS)("%s renders children", (_name, Comp) => {
    render(<Comp>child-text</Comp>);
    expect(screen.getByText("child-text")).toBeInTheDocument();
  });

  it.each(PARTS)("%s sets data-slot=%s", (_name, Comp, slot) => {
    render(<Comp data-testid="p" />);
    expect(screen.getByTestId("p")).toHaveAttribute("data-slot", slot);
  });

  it.each(PARTS)("%s merges an extra className and keeps base (%s)", (_name, Comp, _slot, base) => {
    render(<Comp data-testid="p" className="extra-cls" />);
    expect(screen.getByTestId("p")).toHaveClass("extra-cls", base);
  });

  it.each(PARTS)("%s with undefined/empty className keeps base", (_name, Comp, _slot, base) => {
    render(
      <>
        <Comp data-testid="u" className={undefined} />
        <Comp data-testid="e" className="" />
      </>,
    );
    expect(screen.getByTestId("u")).toHaveClass(base);
    expect(screen.getByTestId("e")).toHaveClass(base);
  });

  it.each(PARTS)("%s renders with empty children", (_name, Comp) => {
    render(<Comp data-testid="p" />);
    expect(screen.getByTestId("p")).toBeEmptyDOMElement();
  });

  it("className overrides conflicting base classes", () => {
    render(
      <>
        <Card data-testid="card" className="py-2 rounded-none" />
        <CardContent data-testid="content" className="px-0" />
        <CardDescription data-testid="desc" className="text-lg" />
      </>,
    );
    const card = screen.getByTestId("card");
    expect(card).toHaveClass("py-2", "rounded-none");
    expect(card).not.toHaveClass("py-6");
    expect(card).not.toHaveClass("rounded-xl");
    const content = screen.getByTestId("content");
    expect(content).toHaveClass("px-0");
    expect(content).not.toHaveClass("px-6");
    const desc = screen.getByTestId("desc");
    expect(desc).toHaveClass("text-lg");
    expect(desc).not.toHaveClass("text-sm");
  });

  it("Card uses token-based colors", () => {
    render(<Card data-testid="card" />);
    expect(screen.getByTestId("card")).toHaveClass("bg-card", "text-card-foreground");
  });
});
