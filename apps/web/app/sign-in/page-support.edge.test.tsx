// S3.1.1 edges: signing in as the support demo account (plan S3.1.1 AC 1).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, readUsers } from "@/src/data/users";

import SignInPage from "./page";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

const MISMATCH = "That email and password do not match.";

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("Work email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
};

describe("sign-in as Neha (support)", () => {
  it.each(["neha@enzi.example", "  NEHA@ENZI.EXAMPLE "])("works with support-demo for %j and lands on /today", async (email) => {
    render(<SignInPage />);
    fill(email, "support-demo");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-neha");
  });

  it.each([["another role's password", "store-demo"], ["different case", "SUPPORT-DEMO"], ["one character short", "support-dem"], ["empty", ""]])(
    "fails with %s",
    (_, password) => {
      render(<SignInPage />);
      fill("neha@enzi.example", password);
      expect(screen.getByText(MISMATCH)).toBeInTheDocument();
      expect(localStorage.getItem(SESSION_KEY)).toBeNull();
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it("is refused when her account is switched off", () => {
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === "usr-neha" ? { ...u, status: "inactive" } : u))));
    render(<SignInPage />);
    fill("neha@enzi.example", "support-demo");
    expect(screen.getByText(/This account is switched off/)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("the demo account list offers her with the Customer service role", () => {
    render(<SignInPage />);
    expect(screen.getAllByRole("button", { name: /^Sign in as / })).toHaveLength(10);
    expect(screen.getByRole("button", { name: /^Sign in as Neha Kulkarni,/ })).toHaveAccessibleName(/Customer service/);
  });

  it("one click on her demo card signs her in", async () => {
    render(<SignInPage />);
    fireEvent.click(screen.getByRole("button", { name: /^Sign in as Neha Kulkarni,/ }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBe("usr-neha"));
  });
});
