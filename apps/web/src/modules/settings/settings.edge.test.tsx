// S1.20.3 edges: Settings → Users, Roles and permissions, and Reset demo data (ADR-030).
import { ACTIONS, AREAS, ROLES, can } from "@enzi/domain/access";
import { USER_ROLES } from "@enzi/domain";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import ConsoleLayout from "@/app/(console)/layout";
import SettingsPage from "@/app/(console)/settings/page";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { checkCredentials, readUsers, saveUsers } from "@/src/data/users";

import { RolesPage } from "./roles-page";
import { UsersPage } from "./users-page";

const toast = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("next/navigation", () => ({ usePathname: () => "/settings", useRouter: () => ({ push: vi.fn(), replace }) }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  replace.mockClear();
});

const as = (id: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(ui, { wrapper: AppProviders });
};
const rowOf = (name: string) => screen.getByRole("cell", { name }).closest("tr")!;
const find = (id: string) => readUsers().find((u) => u.id === id)!;
const chooseRole = async (name: string, label: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: `Role for ${name}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: label }));
};

const openAdd = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Add a person" }));
  return screen.findByRole("dialog");
};
const fillAdd = (name: string, email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Demo password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Add this person" }));
};

describe("Users: add a person", () => {
  it.each([
    ["upper case", "SUJITH@ENZI.EXAMPLE"],
    ["mixed case with spaces", "  Kabir@Enzi.Example "],
  ])("refuses an email already used, in %s", async (_, email) => {
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd("Dup", email, "pw");
    expect(await screen.findByText("Someone already uses this email.")).toBeInTheDocument();
    expect(readUsers()).toHaveLength(10);
  });

  it("refuses the email of a switched-off person too", async () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-meera" ? { ...u, status: "inactive" as const } : u)));
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd("Dup", "meera@enzi.example", "pw");
    expect(await screen.findByText("Someone already uses this email.")).toBeInTheDocument();
    expect(readUsers()).toHaveLength(10);
  });

  it.each([
    ["an empty name", "", "n@enzi.example", "pw"],
    ["a name of spaces", "   ", "n@enzi.example", "pw"],
    ["an empty email", "New", "", "pw"],
    ["an invalid email", "New", "not-an-email", "pw"],
    ["an empty password", "New", "n@enzi.example", ""],
  ])("refuses %s and saves nothing", async (_, name, email, password) => {
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd(name, email, password);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(readUsers()).toHaveLength(10);
    expect(toast).not.toHaveBeenCalled();
  });

  it("refuses a password of spaces only, as the reset dialog does", async () => {
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd("New", "n@enzi.example", "   ");
    expect(await screen.findByText(/Enter a password/)).toBeInTheDocument();
    expect(readUsers()).toHaveLength(10);
  });

  it("saves the email trimmed and the new person can sign in with any letter case", async () => {
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd("  New Person ", "  New@Enzi.Example  ", "pw-1");
    await waitFor(() => expect(readUsers()).toHaveLength(11));
    const added = readUsers().find((u) => u.name === "New Person")!;
    expect(added.email).toBe("New@Enzi.Example");
    expect(added.status).toBe("active");
    expect(checkCredentials("new@enzi.example", "pw-1").ok).toBe(true);
    expect(checkCredentials("new@enzi.example", "PW-1").ok).toBe(false);
  });

  it("two people added one after the other get different ids", async () => {
    as("usr-sujith", <UsersPage />);
    await openAdd();
    fillAdd("One", "one@enzi.example", "pw");
    await waitFor(() => expect(readUsers()).toHaveLength(11));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openAdd();
    fillAdd("Two", "two@enzi.example", "pw");
    await waitFor(() => expect(readUsers()).toHaveLength(12));
    expect(new Set(readUsers().map((u) => u.id)).size).toBe(12);
  });
});

describe("Users: change role", () => {
  it("changes a role, keeps the rest of the account, with a toast", async () => {
    as("usr-sujith", <UsersPage />);
    await chooseRole("Meera Iyer", "Finance");
    await waitFor(() => expect(find("usr-meera").role).toBe("finance"));
    expect(find("usr-meera")).toMatchObject({ email: "meera@enzi.example", password: "quality-demo", status: "active" });
    expect(toast).toHaveBeenCalledWith("Meera Iyer is now Finance.");
  });

  it("the role picker offers every role, auditor included", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Role for Meera Iyer" }), { key: "Enter" });
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(ROLES.map((r) => r.label));
  });

  it("cannot demote the last active founder", async () => {
    as("usr-sujith", <UsersPage />);
    await chooseRole("Sujith", "Sourcing");
    expect(toast).toHaveBeenCalledWith("At least one active founder has to stay.");
    expect(find("usr-sujith").role).toBe("founder");
  });

  it("a switched-off second founder does not count: the last active one still cannot be demoted", async () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, role: "founder" as const, status: "inactive" as const } : u)));
    as("usr-sujith", <UsersPage />);
    await chooseRole("Sujith", "Auditor");
    expect(toast).toHaveBeenCalledWith("At least one active founder has to stay.");
    expect(find("usr-sujith").role).toBe("founder");
  });

  it("with two active founders, one may be demoted", async () => {
    as("usr-sujith", <UsersPage />);
    await chooseRole("Aditi Rao", "Founder");
    await waitFor(() => expect(find("usr-aditi").role).toBe("founder"));
    await chooseRole("Aditi Rao", "Sourcing");
    await waitFor(() => expect(find("usr-aditi").role).toBe("sourcing"));
  });
});

describe("Users: switch off and on", () => {
  it("with two active founders, the other founder may be switched off", async () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, role: "founder" as const } : u)));
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Aditi Rao")).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(find("usr-aditi").status).toBe("inactive"));
  });

  it("cannot switch yourself off even when another founder exists", () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, role: "founder" as const } : u)));
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Sujith")).getByRole("button", { name: "Switch off" }));
    expect(toast).toHaveBeenCalledWith("You cannot switch off your own account.");
    expect(find("usr-sujith").status).toBe("active");
  });

  it("switched off cannot sign in; switched back on can, with the same password and role", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Farah Khan")).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(find("usr-farah").status).toBe("inactive"));
    expect(checkCredentials("farah@enzi.example", "finance-demo").ok).toBe(false);
    expect(within(rowOf("Farah Khan")).getByText("Switched off")).toBeInTheDocument();

    fireEvent.click(within(rowOf("Farah Khan")).getByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(find("usr-farah").status).toBe("active"));
    expect(find("usr-farah")).toMatchObject({ role: "finance", password: "finance-demo" });
    expect(checkCredentials("farah@enzi.example", "finance-demo").ok).toBe(true);
  });
});

describe("Users: reset password", () => {
  it("a password of spaces only is refused", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Kabir Menon")).getByRole("button", { name: "Reset password" }));
    fireEvent.change(await screen.findByLabelText("New demo password"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    expect(await screen.findByText("Enter a password")).toBeInTheDocument();
    expect(find("usr-kabir").password).toBe("design-demo");
  });

  it("Cancel keeps the old password", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Kabir Menon")).getByRole("button", { name: "Reset password" }));
    fireEvent.change(await screen.findByLabelText("New demo password"), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(find("usr-kabir").password).toBe("design-demo");
  });

  it("the new password signs in and the old one no longer does", async () => {
    as("usr-sujith", <UsersPage />);
    fireEvent.click(within(rowOf("Kabir Menon")).getByRole("button", { name: "Reset password" }));
    fireEvent.change(await screen.findByLabelText("New demo password"), { target: { value: "Fresh-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the password" }));
    await waitFor(() => expect(find("usr-kabir").password).toBe("Fresh-1"));
    expect(checkCredentials("kabir@enzi.example", "Fresh-1").ok).toBe(true);
    expect(checkCredentials("kabir@enzi.example", "design-demo").ok).toBe(false);
  });
});

describe("Users: read-only for non-founders", () => {
  it.each(USER_ROLES.filter((r) => r !== "founder"))("%s sees every person and no control", (role) => {
    as(seed.find((u) => u.role === role)!.id, <UsersPage />);
    for (const u of seed) expect(screen.getByRole("cell", { name: u.name })).toBeInTheDocument();
    for (const name of ["Add a person", "Switch off", "Switch on", "Reset password"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryAllByRole("combobox", { name: /^Role for / })).toHaveLength(0);
    expect(screen.queryByRole("columnheader", { name: /Actions/ })).not.toBeInTheDocument();
  });
});

describe("Roles and permissions", () => {
  const sections = () => {
    // Walk the body: a rowgroup header starts an area; each row header after it is an action.
    const out: { area: string; action: string; row: HTMLTableRowElement }[] = [];
    let area = "";
    for (const tr of Array.from(screen.getByRole("table").querySelectorAll("tbody tr"))) {
      const group = tr.querySelector('th[scope="rowgroup"]');
      if (group) area = group.textContent!;
      else out.push({ area, action: tr.querySelector('th[scope="row"] span')!.textContent!, row: tr as HTMLTableRowElement });
    }
    return out;
  };

  it("every action appears exactly once, under its own area", () => {
    render(<RolesPage />);
    const rows = sections();
    expect(rows).toHaveLength(ACTIONS.length);
    for (const a of ACTIONS) {
      const found = rows.filter((r) => r.action === a.label);
      expect(found, a.key).toHaveLength(1);
      expect(found[0]!.area, a.key).toBe(AREAS.find((x) => x.id === a.area)!.label);
    }
  });

  it("an area with no action has no section", () => {
    render(<RolesPage />);
    const shown = new Set(sections().map((r) => r.area));
    for (const area of AREAS) expect(shown.has(area.label), area.id).toBe(ACTIONS.some((a) => a.area === area.id));
  });

  it("the columns are every role in order", () => {
    render(<RolesPage />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Action", ...ROLES.map((r) => r.label)]);
  });

  it("every tick matches can() for every role × action", () => {
    render(<RolesPage />);
    for (const { action, row } of sections()) {
      const key = ACTIONS.find((a) => a.label === action)!.key;
      const cells = Array.from(row.querySelectorAll("td"));
      expect(cells).toHaveLength(ROLES.length);
      ROLES.forEach((r, i) => {
        const ticked = within(cells[i]!).queryByLabelText(`${r.label} can`) !== null;
        expect(ticked, `${key} × ${r.id}`).toBe(can({ role: r.id, status: "active" }, key));
      });
    }
  });

  it("the auditor column has two ticks, on the read-only attention.seeAll and audit.view", () => {
    render(<RolesPage />);
    const READ_ONLY = ["attention.seeAll", "audit.view"];
    expect(screen.getAllByLabelText("Auditor can")).toHaveLength(READ_ONLY.length);
    expect(screen.getAllByText("Auditor cannot")).toHaveLength(ACTIONS.length - READ_ONLY.length);
    const auditorCol = ROLES.findIndex((r) => r.id === "auditor");
    for (const key of READ_ONLY) {
      const label = ACTIONS.find((a) => a.key === key)!.label;
      const { row } = sections().find((r) => r.action === label)!;
      expect(within(row.querySelectorAll("td")[auditorCol]! as HTMLElement).queryByLabelText("Auditor can"), key).not.toBeNull();
    }
  });

  it("every role is described once", () => {
    render(<RolesPage />);
    for (const r of ROLES) expect(screen.getByText(r.description)).toBeInTheDocument();
  });
});

describe("Reset demo data", () => {
  it("restores the seed users, then signs out and goes to /sign-in", async () => {
    const now = "2026-01-01T00:00:00.000Z";
    saveUsers([
      ...readUsers().map((u) =>
        u.id === "usr-meera" ? { ...u, status: "inactive" as const } : u.id === "usr-aditi" ? { ...u, password: "changed", role: "qc" as const } : u,
      ),
      { id: "usr-extra", name: "Extra", role: "qc", email: "extra@enzi.example", password: "x", status: "active", createdAt: now, updatedAt: now },
    ]);
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(
      <ConsoleLayout>
        <SettingsPage />
      </ConsoleLayout>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset the demo data" }));

    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    expect(readUsers().map(({ createdAt: _c, updatedAt: _u, ...u }) => u)).toEqual(seed);
    expect(checkCredentials("aditi@enzi.example", "sourcing-demo").ok).toBe(true);
    expect(checkCredentials("aditi@enzi.example", "changed").ok).toBe(false);
    expect(checkCredentials("meera@enzi.example", "quality-demo").ok).toBe(true);
    expect(checkCredentials("extra@enzi.example", "x").ok).toBe(false);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("only roles with demo.reset see the button", () => {
    for (const role of USER_ROLES) {
      const view = as(seed.find((u) => u.role === role)!.id, <SettingsPage />);
      const has = screen.queryByRole("button", { name: "Reset demo data" }) !== null;
      expect(has, role).toBe(can({ role, status: "active" }, "demo.reset"));
      view.unmount();
      localStorage.clear();
    }
  });

  it("Settings links to Users and Roles and permissions", () => {
    as("usr-anil", <SettingsPage />);
    expect(screen.getByRole("link", { name: "Users" })).toHaveAttribute("href", "/settings/users");
    expect(screen.getByRole("link", { name: "Roles and permissions" })).toHaveAttribute("href", "/settings/roles");
  });

  it.each(["usr-sujith", "usr-anil"])("Users and Roles pages are titled for %s", (id) => {
    as(id, <><UsersPage /><RolesPage /></>);
    expect(screen.getByRole("heading", { level: 1, name: "Users" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Roles and permissions" })).toBeInTheDocument();
  });
});
