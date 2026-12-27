import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers } from "@/src/data/users";

import { RolesPage } from "./roles-page";
import { UsersPage } from "./users-page";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
});

const as = (id: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(ui, { wrapper: AppProviders });
};

describe("UsersPage", () => {
  it("lists everyone to the founder with actions", () => {
    as("usr-sujith", <UsersPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Users" })).toBeInTheDocument();
    expect(screen.getByText("Anil Mehta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a person" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Switch off" }).length).toBeGreaterThan(0);
  });

  it("is a read-only list for anyone else", () => {
    as("usr-aditi", <UsersPage />);
    expect(screen.getByText("Anil Mehta")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a person" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch off" })).not.toBeInTheDocument();
    expect(screen.getByText(/Only the founder can change this list/)).toBeInTheDocument();
  });

  it("switches a person off and on, with a toast each time", async () => {
    as("usr-sujith", <UsersPage />);
    const row = screen.getByText("Meera Iyer").closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(readUsers().find((u) => u.id === "usr-meera")?.status).toBe("inactive"));
    expect(toast).toHaveBeenCalledWith("Meera Iyer is switched off and can no longer sign in.");
    fireEvent.click(within(screen.getByText("Meera Iyer").closest("tr")!).getByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(readUsers().find((u) => u.id === "usr-meera")?.status).toBe("active"));
  });

  it("does not let the founder switch themselves off", () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(screen.getByText("Sujith").closest("tr")!).getByRole("button", { name: "Switch off" }));
    expect(toast).toHaveBeenCalledWith("You cannot switch off your own account.");
    expect(readUsers().find((u) => u.id === "usr-sujith")?.status).toBe("active");
  });

  it("adds a person, who can then sign in", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(screen.getByRole("button", { name: "Add a person" }));
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Second Founder" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "second@enzi.example" } });
    fireEvent.change(screen.getByLabelText("Demo password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Add this person" }));
    await waitFor(() => expect(readUsers().some((u) => u.email === "second@enzi.example")).toBe(true));
    expect(toast).toHaveBeenCalledWith("Second Founder can now sign in.");
    expect(readUsers().find((u) => u.email === "second@enzi.example")).toMatchObject({ role: "sourcing", status: "active", password: "x" });
  });

  it("adds a person, refusing a duplicate email and a missing name", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(screen.getByRole("button", { name: "Add a person" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add this person" }));
    expect(await screen.findAllByText(/Too small|required|Enter/i)).not.toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dup" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ADITI@enzi.example" } });
    fireEvent.change(screen.getByLabelText("Demo password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Add this person" }));
    expect(await screen.findByText("Someone already uses this email.")).toBeInTheDocument();
    expect(readUsers()).toHaveLength(10);
  });

  it("resets a demo password", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(screen.getByText("Kabir Menon").closest("tr")!).getByRole("button", { name: "Reset password" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save the password" }));
    expect(await screen.findByText("Enter a password")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New demo password"), { target: { value: "fresh-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    await waitFor(() => expect(readUsers().find((u) => u.id === "usr-kabir")?.password).toBe("fresh-pass"));
    expect(toast).toHaveBeenCalledWith("Kabir Menon's demo password is changed.");
  });
});

describe("RolesPage", () => {
  it("describes every role and shows a tick matrix by area, read-only", () => {
    render(<RolesPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Roles and permissions" })).toBeInTheDocument();
    expect(screen.getByText(/Reads everything in Buying and Reports/)).toBeInTheDocument();
    const row = screen.getByText("Raise and edit purchase orders").closest("tr")!;
    expect(within(row).getAllByLabelText(/can$/).map((e) => e.getAttribute("aria-label"))).toEqual(["Founder can", "Sourcing can"]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
