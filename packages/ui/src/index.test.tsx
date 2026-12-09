import { render, screen } from "@testing-library/react";

import * as ui from "./index";
import {
  Badge,
  badgeVariants,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cn,
  Input,
} from "./index";

describe("@enzi/ui public index", () => {
  it("exports every public symbol", () => {
    for (const name of [
      "Button",
      "buttonVariants",
      "Input",
      "Card",
      "CardHeader",
      "CardTitle",
      "CardDescription",
      "CardContent",
      "CardFooter",
      "Badge",
      "badgeVariants",
      "cn",
    ]) {
      expect(ui).toHaveProperty(name);
      expect(typeof (ui as Record<string, unknown>)[name]).toBe("function");
    }
  });

  it("cn from index merges and resolves conflicts", () => {
    expect(cn("px-2", undefined, "px-4")).toBe("px-4");
  });

  it("buttonVariants / badgeVariants from index return strings", () => {
    expect(buttonVariants()).toContain("bg-primary");
    expect(buttonVariants({ variant: "destructive" })).toContain("text-destructive");
    expect(badgeVariants()).toContain("bg-primary");
    expect(badgeVariants({ variant: "outline" })).toContain("text-foreground");
  });

  it("all components render from the index", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>T</CardTitle>
          <CardDescription>D</CardDescription>
        </CardHeader>
        <CardContent>
          <Input placeholder="P" />
          <Badge>B</Badge>
        </CardContent>
        <CardFooter>
          <Button>Ok</Button>
        </CardFooter>
      </Card>,
    );
    expect(screen.getByRole("button", { name: "Ok" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("P")).toBeInTheDocument();
    for (const t of ["T", "D", "B"]) expect(screen.getByText(t)).toBeInTheDocument();
  });
});
