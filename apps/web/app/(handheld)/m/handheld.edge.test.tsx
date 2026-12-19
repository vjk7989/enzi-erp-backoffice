// S4.1.2 edges: the handheld layout and home (ADR-035 #1, #5). Links only; the /m/* children come later.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { UserRole } from "@enzi/domain";
import { can } from "@enzi/domain/access";
import { act, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";
import { locationRepo } from "@/src/modules/buying/masters";

import HandheldLayout from "./layout";
import HandheldHome from "./page";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/m" }));

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

const SECRET = "handheld content";
const layout = () => render(<HandheldLayout>{<p>{SECRET}</p>}</HandheldLayout>);
const patchUser = (id: string, patch: Record<string, unknown>) =>
  saveUsers(readUsers().map((u) => (u.id === id ? ({ ...u, ...patch } as typeof u) : u)));

const RECEIVE = ["Receive transfer", "/m/receive"];
const RECEIVE_GOODS = ["Receive goods", "/m/receive-goods"];
const PUTAWAY = ["Put away", "/m/putaway"];
const PICK = ["Pick", "/m/pick"];
const COUNT = ["Count", "/m/count"];
const APPROVALS = ["Approvals", "/m/approvals"];
// The action links only: S4.3.6 adds task links in the "My tasks" section below them, which do not count here.
const links = () =>
  screen
    .queryAllByRole("link")
    .filter((a) => !a.closest('section[aria-label="My tasks"]'))
    .map((a) => [a.textContent, a.getAttribute("href")]);
// Let the location query resolve, so a "hidden" result is not just "not loaded yet".
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));
const home = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<HandheldHome />, { wrapper: AppProviders });
};

describe("/m layout: the guard", () => {
  it("signed out: renders neither the page nor the top bar and goes to /sign-in", () => {
    const { container } = layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back to console" })).not.toBeInTheDocument();
    expect(container.textContent).toBe("");
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it.each([
    ["an unknown saved id", "usr-ghost"],
    ["an empty saved id", ""],
  ])("%s counts as signed out (strict session: no fallback to the first account)", (_, id) => {
    localStorage.setItem(SESSION_KEY, id);
    const { container } = layout();
    expect(container.textContent).not.toMatch(/Sujith/);
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("an inactive user sees nothing, goes to /sign-in and the saved session is cleared", async () => {
    patchUser("usr-rajesh", { status: "inactive" });
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    const { container } = layout();
    expect(container.textContent).not.toMatch(/Rajesh/);
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("the layout source is strictSession + RequireSignIn around HandheldShell", () => {
    const src = readFileSync(join(__dirname, "layout.tsx"), "utf8");
    expect(src).toMatch(/<AppProviders strictSession>\s*<RequireSignIn>\s*<HandheldShell>/);
  });
});

describe("/m layout: the shell", () => {
  it("signed in: top bar with the user's name and Back to console (/today), the page, no redirect", () => {
    localStorage.setItem(SESSION_KEY, "usr-priya");
    layout();
    const bar = screen.getByRole("banner");
    expect(within(bar).getByText("Priya Nair")).toBeInTheDocument();
    expect(within(bar).getByRole("link", { name: "Back to console" })).toHaveAttribute("href", "/today");
    expect(screen.getByRole("main")).toHaveTextContent(SECRET);
    expect(replace).not.toHaveBeenCalled();
  });

  it("has no sidebar or console navigation", () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    const { container } = layout();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(container.querySelector("aside, nav")).toBeNull();
    // the only link in the frame is Back to console
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Back to console"]);
  });

  it("is hidden when printing (print:hidden on the frame that holds the bar and the page)", () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    layout();
    const frame = screen.getByRole("banner").parentElement!;
    expect(frame).toHaveClass("print:hidden");
    expect(frame).toContainElement(screen.getByRole("main"));
  });

  it("Back to console is a big touch target (min-h-12)", () => {
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    layout();
    expect(screen.getByRole("link", { name: "Back to console" })).toHaveClass("min-h-12");
  });
});

describe("/m home: every role × the five links", () => {
  const roles: [UserRole, string, string[][]][] = [
    ["founder", "usr-sujith", [RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT, APPROVALS]],
    ["warehouse", "usr-rajesh", [RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT]],
    ["store", "usr-priya", [RECEIVE, COUNT]],
    ["sourcing", "usr-aditi", [RECEIVE_GOODS]],
    ["designer", "usr-kabir", []],
    ["qc", "usr-meera", []],
    ["finance", "usr-farah", [APPROVALS]],
    ["support", "usr-neha", []],
    ["auditor", "usr-anil", []],
  ];

  it.each(roles)("%s (%s) sees exactly its links, in order", (_, id, expected) => {
    home(id);
    expect(links()).toEqual(expected);
  });

  it.each(roles)("%s: the links agree with access.ts", (role, id) => {
    home(id);
    const shown = links().map(([label]) => label);
    expect(shown.includes("Receive transfer")).toBe(can({ role }, "transfer.receive"));
    expect(shown.includes("Receive goods")).toBe(can({ role }, "receipt.post"));
    expect(shown.includes("Pick")).toBe(can({ role }, "transfer.dispatch") || can({ role }, "order.fulfil"));
    expect(shown.includes("Count")).toBe(can({ role }, "stock.count"));
    if (!can({ role }, "stock.move")) expect(shown).not.toContain("Put away");
    expect(shown.includes("Approvals")).toBe(can({ role }, "po.approve"));
  });

  it("every seed role is covered", () => {
    expect(new Set(readUsers().map((u) => u.role))).toEqual(new Set(roles.map(([r]) => r)));
  });
});

describe("/m home: Put away needs bins at the user's place", () => {
  it("a store user whose location gains bins sees Put away", async () => {
    await locationRepo.update("loc-store-bandra", { bins: [{ code: "BK-01", zone: "BACK" }] } as never);
    home("usr-priya");
    await waitFor(() => expect(links()).toEqual([RECEIVE, PUTAWAY, COUNT]));
  });

  it("a store user whose location has an empty bin list does not see Put away", async () => {
    await locationRepo.update("loc-store-bandra", { bins: [] } as never);
    home("usr-priya");
    await settle();
    expect(links()).toEqual([RECEIVE, COUNT]);
  });

  it("a store user with no own location sees Put away", () => {
    patchUser("usr-priya", { locationId: undefined });
    home("usr-priya");
    expect(links()).toEqual([RECEIVE, PUTAWAY, COUNT]);
  });

  it("a store user tied to a location that no longer exists does not see Put away", async () => {
    patchUser("usr-priya", { locationId: "loc-gone" });
    home("usr-priya");
    await settle();
    expect(links()).toEqual([RECEIVE, COUNT]);
  });

  it("a warehouse user tied to the warehouse (which has bins) sees all five", async () => {
    patchUser("usr-rajesh", { locationId: "loc-bhiwandi" });
    home("usr-rajesh");
    await waitFor(() => expect(links()).toEqual([RECEIVE, RECEIVE_GOODS, PUTAWAY, PICK, COUNT]));
  });

  it("a role without stock.move never sees Put away, even with no location", () => {
    home("usr-meera");
    expect(links()).not.toContainEqual(PUTAWAY);
  });

  it("the links are big touch targets (min-h-16)", () => {
    home("usr-sujith");
    for (const a of screen.getAllByRole("link")) expect(a).toHaveClass("min-h-16");
  });
});
