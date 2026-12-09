import { render, screen } from "@testing-library/react";

import SignInPage from "./page";

describe("Sign-in page", () => {
  it("renders the heading 'Sign in to ENZI'", () => {
    render(<SignInPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to ENZI" })).toBeInTheDocument();
  });

  it("has a labelled work email field", () => {
    render(<SignInPage />);
    const email = screen.getByLabelText(/work email/i);
    expect(email).toHaveAttribute("type", "email");
  });

  it("has a labelled password field", () => {
    render(<SignInPage />);
    expect(screen.getByLabelText(/password/i)).toHaveAttribute("type", "password");
  });

  it("Continue links to /today", () => {
    render(<SignInPage />);
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/today");
  });

  it("has exactly one h1 and is inside a main landmark", () => {
    render(<SignInPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("link", { name: "Continue" }));
  });
});
