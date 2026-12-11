// S4.2.6 edges: the area guard on the three real arrivals routes, by role (plan S4.2.6 AC "receipt.post only"; ADR-035 d1:
// Warehouse is seen by founder, qc, warehouse and auditor; everyone else gets the access page).
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { render, screen } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";
import { ArrivalDetail } from "./arrival-detail";
import { ArrivalForm } from "./arrival-form";
import { ArrivalsList } from "./arrivals-list";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
});

// S4.2.6 fix round 1: sourcing reads Warehouse and, holding receipt.post, records arrivals.
const ALLOWED: UserRole[] = ["founder", "sourcing", "qc", "warehouse", "auditor"];
const DENIED: UserRole[] = ["designer", "finance", "store", "support"];
const idFor = (role: UserRole) => seed.find((u) => u.role === role)!.id;

const SCREENS = [
  ["/warehouse/arrivals", <ArrivalsList key="l" />],
  ["/warehouse/arrivals/new", <ArrivalForm key="f" />],
  ["/warehouse/arrivals/view", <ArrivalDetail key="d" id="arr-seed-1" />],
] as const;

const guarded = (role: UserRole, path: string, ui: React.ReactNode) => {
  localStorage.setItem(SESSION_KEY, idFor(role));
  vi.mocked(usePathname).mockReturnValue(path);
  return render(<AreaGuard>{ui}</AreaGuard>, { wrapper: AppProviders });
};

it("the role lists cover every role once", () => {
  expect([...ALLOWED, ...DENIED].sort()).toEqual([...USER_ROLES].sort());
});

describe.each(SCREENS)("%s", (path, ui) => {
  it.each(DENIED)("%s gets the access page and none of the screen", async (role) => {
    guarded(role, path, ui);
    expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByText("ARR-000001")).toBeNull();
    expect(screen.queryByRole("button", { name: "Record arrival" })).toBeNull();
    expect(screen.queryByText("You cannot record an arrival.")).toBeNull();
  });

  it.each(ALLOWED)("%s passes the guard", async (role) => {
    guarded(role, path, ui);
    expect(screen.queryByText("You don't have access to Warehouse.")).toBeNull();
  });
});

describe("qc and the auditor see Warehouse but only read arrivals", () => {
  it.each(["qc", "auditor"] as UserRole[])("%s: list without Record, form closed, detail without Receive goods", async (role) => {
    const list = guarded(role, "/warehouse/arrivals", <ArrivalsList />);
    await screen.findByText("ARR-000001");
    expect(screen.queryByRole("link", { name: /Record an arrival/ })).toBeNull();
    list.unmount();

    const form = guarded(role, "/warehouse/arrivals/new", <ArrivalForm />);
    expect(await screen.findByText("You cannot record an arrival.")).toBeInTheDocument();
    form.unmount();

    guarded(role, "/warehouse/arrivals/view", <ArrivalDetail id="arr-seed-1" />);
    await screen.findByText("ARR-000001");
    expect(screen.queryByRole("link", { name: "Receive goods" })).toBeNull();
  });

  it.each(["warehouse", "sourcing", "founder"] as UserRole[])("%s passes the guard and can record and receive", async (role) => {
    const list = guarded(role, "/warehouse/arrivals", <ArrivalsList />);
    expect(await screen.findByRole("link", { name: /Record an arrival/ })).toBeInTheDocument();
    list.unmount();
    guarded(role, "/warehouse/arrivals/view", <ArrivalDetail id="arr-seed-1" />);
    expect(await screen.findByRole("link", { name: "Receive goods" })).toBeInTheDocument();
  });
});
