import { render, screen } from "@testing-library/react";

import { Badge, badgeVariants } from "./badge";

const VARIANTS = ["default", "secondary", "destructive", "outline"] as const;

describe("Badge edge cases", () => {
  it("renders a span by default with children", () => {
    render(<Badge>New</Badge>);
    const el = screen.getByText("New");
    expect(el.tagName).toBe("SPAN");
    expect(el).toHaveAttribute("data-slot", "badge");
  });

  it("defaults to the default variant", () => {
    render(<Badge>D</Badge>);
    expect(screen.getByText("D")).toHaveClass("bg-primary", "text-primary-foreground");
  });

  it("unknown variant falls back to the default variant", () => {
    const bogus = "bogus" as unknown as "default";
    render(<Badge variant={bogus}>U</Badge>);
    expect(screen.getByText("U")).toHaveClass("bg-primary");
  });

  it.each(VARIANTS)("variant %s matches badgeVariants", (variant) => {
    render(<Badge variant={variant}>V</Badge>);
    expect(screen.getByText("V").className).toBe(badgeVariants({ variant }));
  });

  it.each([
    ["secondary", "bg-secondary"],
    ["destructive", "bg-destructive"],
    ["outline", "text-foreground"],
  ] as const)("variant %s includes %s", (variant, cls) => {
    render(<Badge variant={variant}>V</Badge>);
    expect(screen.getByText("V")).toHaveClass(cls);
  });

  it("each variant produces a distinct class string", () => {
    expect(new Set(VARIANTS.map((variant) => badgeVariants({ variant }))).size).toBe(
      VARIANTS.length,
    );
  });

  it("className overrides conflicting variant class", () => {
    render(<Badge className="bg-secondary">C</Badge>);
    const el = screen.getByText("C");
    expect(el).toHaveClass("bg-secondary");
    expect(el).not.toHaveClass("bg-primary");
  });

  it.each([undefined, ""])("empty className (%j) keeps variant classes", (className) => {
    render(<Badge className={className}>E</Badge>);
    expect(screen.getByText("E").className).toBe(badgeVariants());
  });

  it("renders with empty children", () => {
    render(<Badge data-testid="b" />);
    expect(screen.getByTestId("b")).toBeEmptyDOMElement();
  });

  it("asChild renders the child element", () => {
    render(
      <Badge asChild>
        <a href="/y">Link</a>
      </Badge>,
    );
    const link = screen.getByRole("link", { name: "Link" });
    expect(link).toHaveClass("bg-primary");
  });
});
