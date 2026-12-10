import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { saveUsers, readUsers } from "@/src/data/users";

import { RequireSignIn } from "./require-sign-in";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

const ui = () =>
  render(
    <RequireSignIn>
      <p>secret screen</p>
    </RequireSignIn>,
    { wrapper: AppProviders },
  );

describe("RequireSignIn", () => {
  it("shows nothing and goes to /sign-in when nobody is signed in", () => {
    ui();
    expect(screen.queryByText("secret screen")).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("shows the screen for a signed-in person and does not redirect", () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    ui();
    expect(screen.getByText("secret screen")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("treats an unknown saved id and a switched-off account as signed out", () => {
    localStorage.setItem(SESSION_KEY, "usr-ghost");
    ui();
    expect(replace).toHaveBeenCalledWith("/sign-in");
    replace.mockClear();
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, status: "inactive" as const } : u)));
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    ui();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });
});
