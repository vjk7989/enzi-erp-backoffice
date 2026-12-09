import { render, screen } from "@testing-library/react";

import { Input } from "./input";

describe("Input", () => {
  it("renders a textbox with placeholder", () => {
    render(<Input placeholder="Name" />);
    expect(screen.getByPlaceholderText("Name")).toBeInTheDocument();
  });
});
