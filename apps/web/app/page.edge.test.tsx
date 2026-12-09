import { buttonVariants } from "@enzi/ui";
import { fireEvent, render, screen } from "@testing-library/react";

import Home from "./page";

describe("Home page edge cases", () => {
  it("renders exactly one level-1 heading 'Enzi ERP'", () => {
    render(<Home />);
    const h = screen.getByRole("heading", { level: 1 });
    expect(h).toHaveTextContent(/^Enzi ERP$/);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("renders a Button from @enzi/ui (data-slot + variant classes)", () => {
    render(<Home />);
    const btn = screen.getByRole("button");
    expect(btn).toHaveAttribute("data-slot", "button");
    expect(btn.className).toBe(buttonVariants());
    expect(btn).toHaveAccessibleName();
    expect(btn).toBeEnabled();
  });

  it("button click does not throw", () => {
    render(<Home />);
    expect(() => fireEvent.click(screen.getByRole("button"))).not.toThrow();
  });

  it("is wrapped in a main landmark", () => {
    render(<Home />);
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("button"));
  });
});
