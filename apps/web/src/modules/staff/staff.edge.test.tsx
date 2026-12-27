// E39.2 edges: a store manager stays inside their store by every route, saving, the export and the seed.
import type { Account } from "@enzi/domain/access";
import { StaffSchema, staffProblem, type Staff, type StaffInput } from "@enzi/domain/staff/staff";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { saveRights } from "@/src/data/role-permissions";
import companies from "@/src/data/seed/companies.json";
import locations from "@/src/data/seed/locations.json";
import businesses from "@/src/data/seed/selling/business-customers.json";
import customers from "@/src/data/seed/selling/customers.json";
import staffSeed from "@/src/data/seed/staff.json";
import suppliers from "@/src/data/seed/suppliers.json";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers } from "@/src/data/users";
import { companyHooks } from "@/src/modules/buying/masters";
import { downloadCsv } from "@/src/modules/buying/reports/csv";
import { AreaGuard } from "@/src/shell/area-guard";

import { staffRepo, useSaveStaff } from "./data";
import { StaffList } from "./list";
import { StaffForm, StaffRecord } from "./record";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/staff"), useRouter: () => ({ push }) }));
vi.mock("@/src/modules/buying/reports/csv", async (orig) => ({ ...(await orig<typeof import("@/src/modules/buying/reports/csv")>()), downloadCsv: vi.fn() }));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  resetAll();
  push.mockClear();
  vi.mocked(downloadCsv).mockClear();
});
afterEach(() => vi.restoreAllMocks());

const PRIYA = "usr-priya"; // the Bandra store
const HR = "usr-devika";
const SIGN_IN_NOTE = "Also switch off the sign-in in Settings, if there is one.";
const NOT_FOUND = "We could not find this person.";
const user = (id: string): Account => readUsers().find((u) => u.id === id)!;
const as = (id: string, node: React.ReactNode) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(node, { wrapper: AppProviders });
};
const input: StaffInput = { name: "Asha Test", companyId: "co-in", locationId: "loc-store-bandra", job: "Cashier", type: "full-time", joinedOn: "2026-12-01", weeklyOff: [0], paidLeaveDays: 18 };
const all = async () => (await staffRepo.list({ pageSize: 1000 })).items;
/** The save function itself, once the companies are there. */
const saver = async (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  const { result } = renderHook(() => ({ save: useSaveStaff(), ready: companyHooks.useList({ pageSize: 10_000 }).isSuccess }), { wrapper: AppProviders });
  await waitFor(() => expect(result.current.ready).toBe(true));
  return result.current.save;
};
const options = async (label: string) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name: label }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return screen.findAllByRole("option");
};
const csv = () => {
  fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  return vi.mocked(downloadCsv).mock.lastCall![1].split("\r\n");
};
const search = (text: string) => fireEvent.change(screen.getByLabelText("Search the table"), { target: { value: text } });

describe("a store manager and other stores", () => {
  it("the list, its filters, the search and the CSV hold the own store only, those who left included", async () => {
    await staffRepo.update("emp-002", { leftOn: "2026-11-30" });
    await staffRepo.update("emp-003", { leftOn: "2026-11-30" });
    as(PRIYA, <StaffList />);
    expect(await screen.findByText("1 of 2 people")).toBeInTheDocument();
    fireEvent.click(screen.getByText("All", { selector: "button, label, button *" }));
    expect(await screen.findByText("2 of 2 people")).toBeInTheDocument();
    expect(csv().slice(1).map((l) => l.split(",")[1])).toEqual(["Vikram Joshi", "Lakshmi Pillai"]);
    search("Rohan");
    await waitFor(() => expect(screen.queryByText("Vikram Joshi")).not.toBeInTheDocument());
    expect(screen.queryByText("Rohan Das")).not.toBeInTheDocument();
    search("");
    expect((await options("Place")).map((o) => o.textContent)).toEqual(["All places", "Mumbai Bandra store"]);
  });

  it("another store's person reads as not there by address; the own person opens without Edit", async () => {
    const other = as(PRIYA, <StaffRecord id="emp-003" />);
    expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Rohan");
    other.unmount();
    as(PRIYA, <StaffRecord id="emp-001" />);
    expect(await screen.findByRole("heading", { name: "Vikram Joshi" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("cannot save by the new address, the edit address or the save function", async () => {
    for (const id of [undefined, "emp-001", "emp-003"]) {
      const { unmount } = as(PRIYA, <StaffForm id={id} />);
      expect(await screen.findByText("HR and the founder keep the staff list.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save person" }), String(id)).not.toBeInTheDocument();
      unmount();
    }
    const before = await all();
    const save = await saver(PRIYA);
    for (const id of [undefined, "emp-001", "emp-003"]) {
      let result: Awaited<ReturnType<typeof save>> | undefined;
      await act(async () => void (result = await save(id, input, user(PRIYA))));
      expect(result).toEqual({ ok: false, error: "Only the founder and HR can change the staff list." });
    }
    expect(await all()).toEqual(before);
  });

  it("given the right to keep staff, still does not open another store's person at the edit address", async () => {
    await saveRights([{ role: "store", kind: "action", key: "staff.manage", allowed: true }]);
    as(PRIYA, <StaffForm id="emp-003" />);
    await waitFor(() => expect(screen.queryByDisplayValue("Rohan Das") ?? screen.queryByText(NOT_FOUND)).not.toBeNull());
    expect(screen.queryByDisplayValue("Rohan Das")).not.toBeInTheDocument();
  });

  it("a person moved to another store leaves the first manager's list and keeps the number", async () => {
    const save = await saver(HR);
    const { id, number, history, ...details } = (await staffRepo.get("emp-001"))!;
    await act(async () => void (await save(id, { ...details, locationId: "loc-store-khan" }, user(HR))));
    expect(await staffRepo.get(id)).toMatchObject({ number, locationId: "loc-store-khan", history: [...history, { by: "Devika Shah", text: "Changed the details." }] });
    const list = as(PRIYA, <StaffList />);
    expect(await screen.findByText("1 of 1 people")).toBeInTheDocument();
    list.unmount();
    as(PRIYA, <StaffRecord id={id} />);
    expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
  });
});

describe("saving", () => {
  it("two new people saved at once get two numbers, and unknown extra fields are not stored", async () => {
    const save = await saver(HR);
    const sneaky = { ...input, name: "Bela Test", aadhaar: "999988887777", basicMinor: 7654321 } as StaffInput;
    await act(async () => void (await Promise.all([save(undefined, input, user(HR)), save(undefined, sneaky, user(HR))])));
    expect((await all()).slice(-2).map((s) => [s.name, s.number])).toEqual([["Asha Test", "EMP-0011"], ["Bela Test", "EMP-0012"]]);
    for (const key of Object.keys(localStorage)) expect(localStorage.getItem(key), key).not.toMatch(/999988887777|7654321/);
  });

  it("a double click saves once", async () => {
    as(HR, <StaffForm id="emp-001" />);
    fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "Senior associate" } });
    const button = screen.getByRole("button", { name: "Save person" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/staff/view?id=emp-001"));
    expect((await staffRepo.get("emp-001"))!.history).toHaveLength(1);
  });

  it("a leaving date set and removed again: the note comes and goes, and the person is working again", async () => {
    await staffRepo.update("emp-001", { leftOn: "2026-11-30" });
    const { unmount } = as(HR, <StaffForm id="emp-001" />);
    const left = await screen.findByLabelText("Left on");
    expect(screen.getByText(SIGN_IN_NOTE)).toBeInTheDocument();
    fireEvent.change(left, { target: { value: "" } });
    expect(screen.queryByText(SIGN_IN_NOTE)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save person" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = (await staffRepo.get("emp-001"))!;
    expect(row.leftOn).toBeUndefined();
    expect(row.history).toMatchObject([{ by: "Devika Shah", text: "Leaving date removed." }]);
    unmount();
    as(HR, <StaffRecord id="emp-001" />);
    expect(await screen.findByRole("heading", { name: "Vikram Joshi" })).toBeInTheDocument();
    expect(screen.queryByText(SIGN_IN_NOTE)).not.toBeInTheDocument();
  });

  it("saving before the companies have loaded does not claim that no company is chosen", async () => {
    vi.spyOn(companyHooks, "useList").mockReturnValue({ data: undefined, isPending: true } as ReturnType<typeof companyHooks.useList>);
    as(HR, <StaffForm id="emp-001" />);
    fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "Senior associate" } });
    fireEvent.click(screen.getByRole("button", { name: "Save person" }));
    await waitFor(() => expect(screen.queryByRole("alert") ?? (push.mock.calls.length > 0 || null)).not.toBeNull());
    expect(screen.queryByText("Choose the company.")).not.toBeInTheDocument();
  });
});

describe("the list for HR", () => {
  it("someone who left is under Left and All, and the CSV follows the filter; a name starting with = is plain text", async () => {
    await staffRepo.update("emp-001", { name: "=HYPERLINK(1)", leftOn: "2026-11-30" });
    as(HR, <StaffList />);
    expect(await screen.findByText("9 of 10 people")).toBeInTheDocument();
    expect(screen.queryByText("=HYPERLINK(1)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Left", { selector: "button, label, button *" }));
    expect(await screen.findByText("1 of 10 people")).toBeInTheDocument();
    expect(csv()).toEqual(["Number,Name,Place,Job,Type,Joined,Left", "EMP-0001,'=HYPERLINK(1),Mumbai Bandra store,Sales associate,Full-time,2024-06-03,2026-11-30"]);
  });

  it("place and type narrow together", async () => {
    as(HR, <StaffList />);
    await screen.findByText("10 of 10 people");
    fireEvent.click(within((await options("Type"))[0].parentElement!).getByText("Full-time"));
    expect(await screen.findByText("8 of 10 people")).toBeInTheDocument();
    fireEvent.click((await options("Place")).find((o) => o.textContent === "ENZI head office Mumbai")!);
    expect(await screen.findByText("1 of 10 people")).toBeInTheDocument();
    expect(screen.getByText("Sunita Chavan")).toBeInTheDocument();
  });
});

describe("addresses under /staff", () => {
  const PAYROLL = ["/staff/payroll", "/staff/payroll/", "/staff/payroll/run?id=1"];
  it.each([
    [PRIYA, false, true],
    [HR, true, true],
    ["usr-farah", false, false],
    ["usr-anil", false, false],
  ])("%s: payroll %s, the rest of Staff %s", (id, payroll, staff) => {
    // /staff/payrollx only starts with the same letters: it is Staff, not Payroll.
    for (const [path, shown] of [...PAYROLL.map((p) => [p, payroll] as const), ["/staff/payrollx", staff], ["/staff", staff], ["/staff/edit?id=emp-003", staff]] as const) {
      vi.mocked(usePathname).mockReturnValue(path);
      const { unmount } = as(id, <AreaGuard><p>the page</p></AreaGuard>);
      expect(screen.queryByText("the page") !== null, path).toBe(shown);
      if (!shown) expect(screen.getByText(`You don't have access to ${PAYROLL.includes(path) ? "Payroll" : "Staff"}.`), path).toBeInTheDocument();
      unmount();
    }
  });
});

describe("the seed", () => {
  const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
  const rows = staffSeed as unknown as Staff[];

  it("10 people pass the schema and staffProblem, with the spread of the spec and their own numbers", () => {
    for (const s of rows) {
      expect(StaffSchema.strict().safeParse({ ...s, ...stamp }).success, s.name).toBe(true);
      expect(staffProblem(s, locations as never, companies as never), s.name).toBeUndefined();
    }
    expect(new Set(rows.map((s) => s.number)).size).toBe(10);
    expect(rows.filter((s) => s.companyId === "co-in")).toHaveLength(8);
    expect(rows.filter((s) => s.companyId === "co-sg")).toHaveLength(2);
    expect(rows.filter((s) => s.type === "contract")).toHaveLength(1);
    expect(rows.filter((s) => s.type === "per-visit")).toHaveLength(1);
    const perStore = locations.filter((l) => l.kind === "store").map((l) => rows.filter((s) => s.locationId === l.id).length);
    expect(perStore.filter((n) => n > 0).sort()).toEqual([1, 2, 2]);
  });

  it("no name is a user's, a customer's, a supplier's or a business customer's, contacts included", () => {
    const others = JSON.stringify([users, customers, suppliers, businesses]).toLowerCase();
    expect(others).toContain("aarav shah");
    for (const s of rows) expect(others, s.name).not.toContain(s.name.toLowerCase());
  });
});
