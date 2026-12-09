import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Input } from "./input";

describe("Input edge cases", () => {
  it("renders a textbox when no type is given and omits the type attribute", () => {
    render(<Input />);
    const input = screen.getByRole("textbox");
    expect(input).not.toHaveAttribute("type");
  });

  it.each(["email", "password", "number", "search"])("passes type=%s", (type) => {
    render(<Input type={type} data-testid="i" />);
    expect(screen.getByTestId("i")).toHaveAttribute("type", type);
  });

  it("passes placeholder", () => {
    render(<Input placeholder="Name" />);
    expect(screen.getByPlaceholderText("Name")).toBeInTheDocument();
  });

  it("is disabled when disabled", () => {
    render(<Input disabled />);
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it("controlled value + onChange", () => {
    function Controlled() {
      const [v, setV] = React.useState("a");
      return <Input value={v} onChange={(e) => setV(e.target.value)} />;
    }
    render(<Controlled />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("a");
    fireEvent.change(input, { target: { value: "abc" } });
    expect(input).toHaveValue("abc");
  });

  it("onChange receives the event", () => {
    const onChange = vi.fn();
    render(<Input onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("empty-string value renders empty", () => {
    render(<Input value="" onChange={() => {}} />);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("className overrides conflicting base classes", () => {
    render(<Input className="h-12 px-1" />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveClass("h-12", "px-1");
    expect(input).not.toHaveClass("h-9");
    expect(input).not.toHaveClass("px-3");
    expect(input).toHaveClass("border-input");
  });

  it.each([undefined, ""])("empty className (%j) keeps base classes", (className) => {
    render(<Input className={className} />);
    expect(screen.getByRole("textbox")).toHaveClass("h-9", "border-input", "w-full");
  });

  it("forwards aria-* and ref", () => {
    const ref = React.createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-invalid="true" aria-label="Email" />);
    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute("data-slot", "input");
  });
});
