import { render, screen } from "@testing-library/react";

import Home from "./page";

describe("Home page", () => {
  it("renders heading and button", () => {
    render(<Home />);
    expect(screen.getByRole("heading", { name: "Enzi ERP" })).toBeInTheDocument();
    expect(screen.getByRole("button")).toBeInTheDocument();
  });
});
