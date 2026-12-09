import { render, screen } from "@testing-library/react";

import { Field, Textarea } from "./field";
import { Input } from "./input";
import { Skeleton } from "./skeleton";

describe("Field", () => {
  it("labels the control and shows hint and error", () => {
    render(
      <Field label="Supplier" htmlFor="s" hint="As on the invoice" error="Required">
        <Input id="s" />
      </Field>,
    );
    expect(screen.getByLabelText("Supplier")).toBeInTheDocument();
    expect(screen.getByText("As on the invoice")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Required");
  });

  it("renders a textarea", () => {
    render(<Textarea aria-label="Notes" />);
    expect(screen.getByRole("textbox", { name: "Notes" })).toBeInTheDocument();
  });

  it("Skeleton is hidden from assistive tech", () => {
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
  });
});
