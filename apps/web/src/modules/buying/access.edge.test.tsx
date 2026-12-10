// S1.20.4b edges (ADR-030 + addendum): masters are founder + sourcing only, everyone else reads; reports follow canSee.
import { ACTIONS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, readUsers, saveUsers } from "@/src/data/users";

import { ContractDetail } from "./contracts/contract-detail";
import { contractRepo } from "./contracts/data";
import { ContractForm } from "./contracts/contract-form";
import { ContractsList } from "./contracts/contracts-list";
import { MaterialForm } from "./materials/material-form";
import { MaterialsList } from "./materials/materials-list";
import { ReportsPage } from "./reports/reports-page";
import { supplierRepo } from "./suppliers/data";
import { SupplierDetail } from "./suppliers/supplier-detail";
import { SupplierForm } from "./suppliers/supplier-form";
import { SuppliersList } from "./suppliers/suppliers-list";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/buying",
}));

const READ_ONLY = "You can view this but not change it.";
const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;
const allowed = (role: UserRole, action: string) =>
  (ACTIONS.find((a) => a.key === action)!.roles as readonly string[]).includes(role);

const Strict = ({ children }: { children: ReactNode }) => <AppProviders strictSession>{children}</AppProviders>;

const as = (userId: string | null, ui: ReactElement, strict = false) => {
  if (userId) localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: strict ? Strict : AppProviders });
};

/** Switch a person's role the way Settings → Users does (saved list + notify), as if the founder did it in another tab. */
const changeRole = (id: string, role: UserRole) =>
  act(() => saveUsers(readUsers().map((u) => (u.id === id ? { ...u, role } : u))));

beforeEach(() => {
  localStorage.clear();
  resetAll();
  toast.mockClear();
});

type Master = {
  action: "supplier.manage" | "material.manage" | "contract.manage";
  list: () => ReactElement;
  listReady: () => Promise<unknown>;
  newLabel: string;
  form: (id?: string) => ReactElement;
  editId: string;
  back: { label: string; href: string };
};

const MASTERS: Master[] = [
  {
    action: "supplier.manage",
    list: () => <SuppliersList />,
    listReady: () => screen.findByRole("link", { name: "Shree Textiles Surat" }),
    newLabel: "New supplier",
    form: (id) => <SupplierForm id={id} />,
    editId: "sup-kavya",
    back: { label: "Back to suppliers", href: "/buying/suppliers" },
  },
  {
    action: "material.manage",
    list: () => <MaterialsList />,
    listReady: () => screen.findAllByText(/Single jersey 180 gsm/),
    newLabel: "New material",
    form: (id) => <MaterialForm id={id} />,
    editId: "mat-jer-ember",
    back: { label: "Back to materials", href: "/buying/materials" },
  },
  {
    action: "contract.manage",
    list: () => <ContractsList />,
    listReady: () => screen.findByRole("link", { name: "Jersey and rib rate agreement" }),
    newLabel: "New contract",
    form: (id) => <ContractForm id={id} />,
    editId: "ct-shree-jersey",
    back: { label: "Back to contracts", href: "/buying/contracts" },
  },
];

// Every role × every master, expected outcome read from the ACTIONS matrix (not hand-written).
const MATRIX = ROLES.flatMap((r) => MASTERS.map((m) => [r.id, m.action, allowed(r.id, m.action), m] as const));

describe("the addendum: the three master actions are founder + sourcing exactly", () => {
  it.each(["supplier.manage", "material.manage", "contract.manage"])("%s", (key) => {
    const roles = ROLES.filter((r) => allowed(r.id, key)).map((r) => r.id);
    expect([...roles].sort()).toEqual(["founder", "sourcing"]);
  });
  it("the auditor holds none of them", () => {
    for (const m of MASTERS) expect(allowed("auditor", m.action)).toBe(false);
  });
});

describe("list pages: the New button follows the matrix", () => {
  it.each(MATRIX)("%s / %s → allowed=%s", async (role, _action, ok, m) => {
    as(idFor(role), m.list());
    await m.listReady();
    const link = screen.queryByRole("link", { name: m.newLabel });
    if (ok) expect(link).toHaveAttribute("href", expect.stringContaining("/new"));
    else expect(link).not.toBeInTheDocument();
  });
});

describe("materials list: the row name links to the edit page only for those who may change it", () => {
  it.each(ROLES.map((r) => [r.id, allowed(r.id, "material.manage")] as const))("%s → link=%s", async (role, ok) => {
    as(idFor(role), <MaterialsList />);
    await screen.findAllByText(/Single jersey 180 gsm/);
    const links = screen.queryAllByRole("link", { name: /Single jersey 180 gsm/ });
    if (ok) {
      expect(links.length).toBeGreaterThan(0);
      expect(links[0].getAttribute("href")).toMatch(/\/buying\/materials\/edit\?id=/);
    } else expect(links).toHaveLength(0);
  });
});

describe("direct URLs to new and edit pages follow the matrix", () => {
  it.each(MATRIX)("%s / %s new page → allowed=%s", async (role, _a, ok, m) => {
    as(idFor(role), m.form());
    if (ok) {
      expect((await screen.findAllByRole("textbox")).length).toBeGreaterThan(0);
      expect(screen.queryByText(READ_ONLY)).not.toBeInTheDocument();
    } else {
      expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
      expect(screen.queryAllByRole("textbox")).toHaveLength(0);
      expect(screen.queryByRole("button", { name: /^Save/ })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: m.back.label })).toHaveAttribute("href", m.back.href);
    }
  });

  it.each(MATRIX)("%s / %s edit page → allowed=%s", async (role, _a, ok, m) => {
    as(idFor(role), m.form(m.editId));
    if (ok) {
      expect((await screen.findAllByRole("textbox")).length).toBeGreaterThan(0);
      expect(screen.queryByText(READ_ONLY)).not.toBeInTheDocument();
    } else {
      expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
      expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    }
  });

  it("an edit URL for a record that does not exist still shows the notice to a reader, not 'could not find'", async () => {
    as(idFor("auditor"), <SupplierForm id="sup-nope" />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
  });
});

describe("detail pages: every action button follows the matrix", () => {
  const SUPPLIER_BUTTONS = ["Edit supplier", "Put on hold", "Delete supplier"];
  const CONTRACT_BUTTONS = ["Renew for the next period", "Edit contract", "Delete contract"];
  const anyNamed = (name: string) => [...screen.queryAllByRole("button", { name }), ...screen.queryAllByRole("link", { name })];

  it.each(ROLES.map((r) => [r.id, allowed(r.id, "supplier.manage")] as const))(
    "supplier (active) as %s → actions=%s",
    async (role, ok) => {
      as(idFor(role), <SupplierDetail id="sup-kavya" />);
      await screen.findByRole("heading", { level: 1, name: /Kavya/ });
      for (const name of SUPPLIER_BUTTONS) expect(anyNamed(name).length > 0, name).toBe(ok);
    },
  );

  it.each(ROLES.map((r) => [r.id, allowed(r.id, "supplier.manage")] as const))(
    "supplier (on hold) as %s → release=%s",
    async (role, ok) => {
      as(idFor(role), <SupplierDetail id="sup-padma" />);
      await screen.findByRole("heading", { level: 1, name: /Padma/ });
      expect(screen.queryAllByRole("button", { name: "Release from hold" }).length > 0).toBe(ok);
    },
  );

  // ct-packcraft ended 2026-09-30 and was never renewed, so it stays "expired": Renew + Edit + Delete for writers.
  it.each(ROLES.map((r) => [r.id, allowed(r.id, "contract.manage")] as const))(
    "expired contract as %s → actions=%s",
    async (role, ok) => {
      as(idFor(role), <ContractDetail id="ct-packcraft" />);
      await screen.findByRole("heading", { level: 1, name: "Packaging supply" });
      for (const name of CONTRACT_BUTTONS) expect(anyNamed(name).length > 0, name).toBe(ok);
    },
  );
});

describe("signed out and switched-off accounts (strict session, as in the console)", () => {
  it.each(MASTERS.map((m) => [m.action, m] as const))("signed out: %s list has no New button and forms show the notice", async (_a, m) => {
    const list = as(null, m.list(), true);
    await m.listReady();
    expect(screen.queryByRole("link", { name: m.newLabel })).not.toBeInTheDocument();
    list.unmount();
    as(null, m.form(), true);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
  });

  it("signed out: supplier and contract details show no actions", async () => {
    const a = as(null, <SupplierDetail id="sup-kavya" />, true);
    await screen.findByRole("heading", { level: 1, name: /Kavya/ });
    expect(screen.queryByRole("button", { name: "Put on hold" })).not.toBeInTheDocument();
    a.unmount();
    as(null, <ContractDetail id="ct-packcraft" />, true);
    await screen.findByRole("heading", { level: 1, name: "Packaging supply" });
    expect(screen.queryByRole("button", { name: "Renew for the next period" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete contract" })).not.toBeInTheDocument();
  });

  it("signed out: reports show the access page and no CSV", async () => {
    as(null, <ReportsPage />, true);
    expect(await screen.findByText("You don't have access to Reports.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
  });

  it("a switched-off sourcing account gets no master actions and no reports", async () => {
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, status: "inactive" } : u))));
    const a = as("usr-aditi", <SuppliersList />, true);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    expect(screen.queryByRole("link", { name: "New supplier" })).not.toBeInTheDocument();
    a.unmount();
    const b = as("usr-aditi", <ContractForm />, true);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    b.unmount();
    as("usr-aditi", <ReportsPage />, true);
    expect(await screen.findByText("You don't have access to Reports.")).toBeInTheDocument();
  });
});

describe("a role change while the page is open", () => {
  it("demoting sourcing hides the supplier actions on the next render", async () => {
    as("usr-aditi", <SupplierDetail id="sup-kavya" />);
    expect(await screen.findByRole("link", { name: "Edit supplier" })).toBeInTheDocument();
    changeRole("usr-aditi", "designer");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Edit supplier" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Put on hold" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete supplier" })).not.toBeInTheDocument();
  });

  it("a stale hold dialog refuses: the hold is not saved and the read-only message is shown", async () => {
    as("usr-aditi", <SupplierDetail id="sup-kavya" />);
    fireEvent.click(await screen.findByRole("button", { name: "Put on hold" }));
    fireEvent.change(await screen.findByLabelText("Why are you holding them?"), { target: { value: "late twice" } });
    changeRole("usr-aditi", "auditor");
    // The dialog's own confirm button is the stale one: it was opened while the person could still act.
    await waitFor(() => expect(screen.queryByRole("link", { name: "Edit supplier" })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Put on hold" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(READ_ONLY));
    expect((await supplierRepo.get("sup-kavya"))?.status).toBe("active");
  });

  it("demoting while the delete-contract confirm is open removes it, and the contract stays", async () => {
    as("usr-aditi", <ContractDetail id="ct-packcraft" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete contract" }));
    changeRole("usr-aditi", "finance");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete contract" })).not.toBeInTheDocument());
    expect(await contractRepo.get("ct-packcraft")).toBeDefined();
  });

  it("demoting hides the New buttons and turns an open form into the notice", async () => {
    const a = as("usr-aditi", <MaterialsList />);
    expect(await screen.findByRole("link", { name: "New material" })).toBeInTheDocument();
    changeRole("usr-aditi", "qc");
    await waitFor(() => expect(screen.queryByRole("link", { name: "New material" })).not.toBeInTheDocument());
    a.unmount();
    changeRole("usr-aditi", "sourcing");
    as("usr-aditi", <SupplierForm />);
    expect((await screen.findAllByRole("textbox")).length).toBeGreaterThan(0);
    changeRole("usr-aditi", "warehouse");
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("promoting a designer to sourcing shows the actions", async () => {
    as("usr-kabir", <ContractsList />);
    await screen.findByRole("link", { name: "Jersey and rib rate agreement" });
    expect(screen.queryByRole("link", { name: "New contract" })).not.toBeInTheDocument();
    changeRole("usr-kabir", "sourcing");
    expect(await screen.findByRole("link", { name: "New contract" })).toBeInTheDocument();
  });

  it("a change written to storage by another tab applies on this tab's next render", async () => {
    const view = as("usr-aditi", <SuppliersList />);
    expect(await screen.findByRole("link", { name: "New supplier" })).toBeInTheDocument();
    // Another tab writes storage only; this tab is not notified until it renders again.
    localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, role: "auditor" } : u))));
    view.rerender(<SuppliersList />);
    await waitFor(() => expect(screen.queryByRole("link", { name: "New supplier" })).not.toBeInTheDocument());
  });

  it("losing reports access while on the page swaps it for the access page", async () => {
    as("usr-farah", <ReportsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeInTheDocument();
    changeRole("usr-farah", "warehouse");
    expect(await screen.findByText("You don't have access to Reports.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
  });
});

describe("reports follow canSee(user, 'reports') for every role", () => {
  it.each(ROLES.map((r) => [r.id, canSee({ role: r.id, status: "active" }, "reports")] as const))(
    "%s → reports=%s",
    async (role, ok) => {
      as(idFor(role), <ReportsPage />);
      if (ok) {
        expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeInTheDocument();
        expect(await screen.findByRole("button", { name: "Download as CSV" })).toBeInTheDocument();
      } else {
        expect(await screen.findByText("You don't have access to Reports.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
        expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
      }
    },
  );
});
