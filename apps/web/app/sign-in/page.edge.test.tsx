// S1.20.2 edges: demo sign-in (ADR-030).
import { ROLES } from "@enzi/domain/access";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { SESSION_KEY } from "@/src/data/session";
import seed from "@/src/data/seed/users.json";
import { readUsers, saveUsers } from "@/src/data/users";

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
const roleLabel = (id: string) => ROLES.find((r) => r.id === id)!.label;

describe("sign-in: email", () => {
  it.each([
    ["upper case", "ADITI@ENZI.EXAMPLE"],
    ["mixed case", "aDiTi@Enzi.Example"],
    ["spaces around", "   aditi@enzi.example   "],
    ["tab and newline around", "\taditi@enzi.example\n"],
  ])("accepts the email in %s", async (_, email) => {
    render(<SignInPage />);
    fill(email, "sourcing-demo");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi");
  });

  it("does not accept an email with a space inside it", () => {
    render(<SignInPage />);
    fill("aditi @enzi.example", "sourcing-demo");
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe("sign-in: password is exact", () => {
  it.each([
    ["different case", "Sourcing-demo"],
    ["all caps", "SOURCING-DEMO"],
    ["a leading space", " sourcing-demo"],
    ["a trailing space", "sourcing-demo "],
    ["one character short", "sourcing-dem"],
    ["one character more", "sourcing-demox"],
    ["empty", ""],
  ])("refuses the password with %s", (_, password) => {
    render(<SignInPage />);
    fill("aditi@enzi.example", password);
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("another account's password does not open this account", () => {
    render(<SignInPage />);
    fill("aditi@enzi.example", "founder-demo");
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe("sign-in: refusals", () => {
  it("wrong email, wrong password and both empty all read the same sentence", () => {
    render(<SignInPage />);
    const texts: string[] = [];
    for (const [e, p] of [
      ["nobody@enzi.example", "sourcing-demo"],
      ["aditi@enzi.example", "wrong"],
      ["", ""],
    ]) {
      fill(e!, p!);
      texts.push(screen.getByText(MISMATCH).textContent!);
    }
    expect(new Set(texts).size).toBe(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("an inactive account with the right password gets its own message, not the mismatch one", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-meera" ? { ...u, status: "inactive" as const } : u)));
    render(<SignInPage />);
    fill("meera@enzi.example", "quality-demo");
    expect(screen.getByText(/This account is switched off/)).toBeInTheDocument();
    expect(screen.queryByText(MISMATCH)).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("an inactive account with a wrong password does not reveal that it exists", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-meera" ? { ...u, status: "inactive" as const } : u)));
    render(<SignInPage />);
    fill("meera@enzi.example", "wrong");
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    expect(screen.queryByText(/This account is switched off/)).not.toBeInTheDocument();
  });

  it("the one-click button of an inactive account is refused too", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-rajesh" ? { ...u, status: "inactive" as const } : u)));
    render(<SignInPage />);
    fireEvent.click(screen.getByRole("button", { name: /^Sign in as Rajesh Patil,/ }));
    expect(screen.getByText(/This account is switched off/)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("a failed attempt does not sign out the person already signed in", () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<SignInPage />);
    fill("aditi@enzi.example", "wrong");
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-farah");
  });

  it("a later good attempt after a bad one signs in", async () => {
    render(<SignInPage />);
    fill("aditi@enzi.example", "wrong");
    fill("aditi@enzi.example", "sourcing-demo");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
  });

  it("a password changed in Settings works and the old one stops working", async () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, password: "new-one" } : u)));
    render(<SignInPage />);
    fill("aditi@enzi.example", "sourcing-demo");
    expect(screen.getByText(MISMATCH)).toBeInTheDocument();
    fill("aditi@enzi.example", "new-one");
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi"));
  });
});

describe("sign-in: demo panel", () => {
  it.each(seed.map((u) => [u.name, u.id, u.role] as const))("%s signs in with one click and lands on /today", async (name, id, role) => {
    render(<SignInPage />);
    fireEvent.click(screen.getByRole("button", { name: `Sign in as ${name}, ${roleLabel(role)}` }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(SESSION_KEY)).toBe(id);
  });

  it("every seed user appears once with role, email and password", () => {
    render(<SignInPage />);
    const panel = screen.getByRole("region", { name: "Try a demo account" });
    const buttons = within(panel).getAllByRole("button");
    expect(buttons).toHaveLength(seed.length);
    for (const u of seed) {
      const b = within(panel).getByRole("button", { name: new RegExp(`^Sign in as ${u.name},`) });
      expect(b).toHaveTextContent(u.name);
      expect(b).toHaveTextContent(roleLabel(u.role));
      expect(b).toHaveTextContent(u.email);
      expect(b).toHaveTextContent(u.password);
    }
  });

  it("a person added in Settings appears in the panel too", () => {
    const now = "2026-01-01T00:00:00.000Z";
    saveUsers([...readUsers(), { id: "usr-new", name: "New Person", role: "qc", email: "new@enzi.example", password: "pw-new", status: "active", createdAt: now, updatedAt: now }]);
    render(<SignInPage />);
    expect(screen.getByRole("button", { name: /^Sign in as New Person,/ })).toHaveTextContent("new@enzi.example");
  });
});
