import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";
import { staffRepo, useSaveStaff, type SaveResult } from "./data";
import { StaffList } from "./list";
import { StaffForm, StaffRecord } from "./record";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => ({ push }) }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

const as = (user: string, node: React.ReactNode) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(node, { wrapper: AppProviders });
};

it("a store manager sees only their store, cannot add or edit, and cannot open another store's person", async () => {
  const { unmount } = as("usr-priya", <StaffList />);
  expect(await screen.findByText("2 of 2 people")).toBeInTheDocument();
  expect(screen.queryByText("Rohan Das")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "New person" })).not.toBeInTheDocument();
  unmount();
  const other = as("usr-priya", <StaffRecord id="emp-003" />);
  expect(await screen.findByText("We could not find this person.")).toBeInTheDocument();
  other.unmount();
  as("usr-priya", <StaffForm id="emp-001" />);
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
});

it("HR records a leaving date: the person stays, with the sign-in reminder and history", async () => {
  const { unmount } = as("usr-devika", <StaffForm id="emp-001" />);
  fireEvent.change(await screen.findByLabelText("Left on"), { target: { value: "2026-11-30" } });
  fireEvent.click(screen.getByRole("button", { name: "Save person" }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect((await staffRepo.get("emp-001"))!).toMatchObject({ number: "EMP-0001", leftOn: "2026-11-30", history: [{ text: "Leaving date set to 30 Nov 2026." }] });
  unmount();
  as("usr-devika", <StaffRecord id="emp-001" />);
  expect(await screen.findByText("Also switch off the sign-in in Settings, if there is one.")).toBeInTheDocument();
});

it.each([
  ["usr-priya", false],
  ["usr-devika", true],
])("everything under /staff/payroll is Payroll, not Staff: %s", (user, allowed) => {
  vi.mocked(usePathname).mockReturnValue("/staff/payroll/runs");
  as(
    user,
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
  );
  expect(screen.queryByText("the page") !== null).toBe(allowed);
});

it("saving a person who is no longer there is refused and creates nobody", async () => {
  localStorage.setItem(SESSION_KEY, "usr-devika");
  const { result } = renderHook(() => useSaveStaff(), { wrapper: AppProviders });
  const { id: _id, number: _n, history: _h, createdAt: _c, updatedAt: _u, ...input } = (await staffRepo.get("emp-001"))!;
  const saved: SaveResult = await result.current("emp-999", input, { id: "usr-devika", name: "Devika Shah", role: "hr" });
  expect(saved).toEqual({ ok: false, error: "This person is no longer on the list." });
  expect((await staffRepo.list({ pageSize: 100 })).total).toBe(10);
});

it("a leaving date still to come keeps the person under Working, with the date", async () => {
  await staffRepo.update("emp-001", { leftOn: "2999-01-31" });
  as("usr-devika", <StaffList />);
  expect(await screen.findByText("10 of 10 people")).toBeInTheDocument();
  expect(screen.getByText("Leaves 31 Jan 2999")).toBeInTheDocument();
});
