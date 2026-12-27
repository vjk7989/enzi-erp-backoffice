import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SESSION_KEY } from "@/src/data/session";
import { saveUsers, readUsers } from "@/src/data/users";

import SignInPage from "./page";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("Work email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
};

describe("Sign-in page", () => {
  it("has the heading, labelled fields, the visual code boxes and the two-step line, in one main landmark", () => {
    render(<SignInPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to ENZI" })).toBeInTheDocument();
    expect(screen.getByLabelText("Work email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getAllByLabelText(/Code digit/)).toHaveLength(6);
    expect(screen.getByText("Two-step sign-in arrives with the live system.")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("signs in with the right email and password, remembers it and goes to Today", async () => {
    render(<SignInPage />);
    fill(" Aditi@enzi.example ", "sourcing-demo");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi");
  });

  it("refuses a wrong password and an unknown email with the same sentence, and does not sign in", () => {
    render(<SignInPage />);
    fill("aditi@enzi.example", "nope");
    expect(screen.getByText("That email and password do not match.")).toBeInTheDocument();
    fill("nobody@enzi.example", "sourcing-demo");
    expect(screen.getByText("That email and password do not match.")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("refuses a switched-off account even with the right password", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, status: "inactive" as const } : u)));
    render(<SignInPage />);
    fill("aditi@enzi.example", "sourcing-demo");
    expect(screen.getByText(/This account is switched off/)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("lists every demo account with its role, email and password, and signs in with one click", async () => {
    render(<SignInPage />);
    expect(screen.getByRole("heading", { level: 2, name: "Try a demo account" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Sign in as / })).toHaveLength(10);
    expect(screen.getByText(/anil@enzi.example · auditor-demo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in as Anil Mehta, Auditor" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-anil");
  });
});
