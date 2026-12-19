import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";
import { delegationRepo } from "@/src/modules/approvals/data";
import { ApprovalRulesPage } from "@/src/modules/settings/approvals-page";
import { localToday } from "@enzi/domain/dates";
import { toast } from "@enzi/ui";

import { DelegationsSection } from "./delegations-section";

/* Edge cases for E12.4 (R7, §4.5): the Delegations section on Settings › Approvals. */

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});

const FOUNDER = "usr-sujith";
const FINANCE = "usr-farah";
const SOURCING = "usr-aditi";
const nameOf = (id: string) => readUsers().find((u) => u.id === id)!.name;
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<DelegationsSection />, { wrapper: AppProviders });
};
const add = (startDate: string, endDate: string, fromUserId = FOUNDER, toUserId = FINANCE) => delegationRepo.create({ fromUserId, toUserId, startDate, endDate });
const stored = async () => (await delegationRepo.list({ pageSize: 50 })).items;
const open = (combo: HTMLElement) => fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
const pick = async (label: string, id: string) => {
  open(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: nameOf(id) }));
};
/** Today shifted by n local days, as yyyy-mm-dd. */
const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localToday(d);
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const rowOf = (meta: string) => screen.getByText(meta).closest<HTMLElement>('[data-slot="list-row"]')!;
const openDialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Delegate approvals" }));
  return screen.findByRole("dialog");
};

describe("edge R7: who can be picked", () => {
  it("'Who is away' offers only people whose role approves (founder, finance)", async () => {
    as(FOUNDER);
    await openDialog();
    open(screen.getByLabelText("Who is away"));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([nameOf(FOUNDER), nameOf(FINANCE)]);
  });

  it("'Who approves for them' offers every active person and leaves out a switched-off one", async () => {
    saveUsers(readUsers().map((u) => (u.id === SOURCING ? { ...u, status: "inactive" as const } : u)));
    as(FOUNDER);
    await openDialog();
    open(screen.getByLabelText("Who approves for them"));
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toEqual(readUsers().filter((u) => u.status === "active").map((u) => u.name));
    expect(names).not.toContain(nameOf(SOURCING));
  });
});

describe("edge R7: form sentences", () => {
  it("the same person on both sides is refused, and nothing is saved", async () => {
    as(FOUNDER);
    await openDialog();
    await pick("Who is away", FINANCE);
    await pick("Who approves for them", FINANCE);
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2027-01-04" } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: "2027-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Pick someone else to approve for them.")).toBeInTheDocument();
    expect(await stored()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("a last day one day before the first day is refused", async () => {
    as(FOUNDER);
    await openDialog();
    await pick("Who is away", FOUNDER);
    await pick("Who approves for them", FINANCE);
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2027-01-04" } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: "2027-01-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("The last day cannot be before the first day.")).toBeInTheDocument();
    expect(await stored()).toEqual([]);
  });

  it("a one-day delegation saves, with the exact toast, under enzi:v1:approval-delegations", async () => {
    as(FOUNDER);
    await openDialog();
    await pick("Who is away", FOUNDER);
    await pick("Who approves for them", FINANCE);
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2027-01-04" } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: "2027-01-04" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(`${nameOf(FINANCE)} approves for ${nameOf(FOUNDER)} from 4 Jan 2027 to 4 Jan 2027.`));
    expect(await stored()).toEqual([expect.objectContaining({ fromUserId: FOUNDER, toUserId: FINANCE, startDate: "2027-01-04", endDate: "2027-01-04" })]);
    expect(JSON.parse(localStorage.getItem("enzi:v1:approval-delegations") ?? "[]")).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("4 Jan 2027 – 4 Jan 2027")).toBeInTheDocument();
  });
});

describe("edge R7: state pills against today, both days inclusive", () => {
  it.each([
    ["first day is today", 0, 3, "Active", "bg-status-green"],
    ["last day is today", -3, 0, "Active", "bg-status-green"],
    ["first day is tomorrow", 1, 3, "Planned", "bg-status-amber"],
    ["last day was yesterday", -3, -1, "Ended", "bg-status-neutral"],
  ])("%s: %s", async (_label, from, to, pill, tone) => {
    await add(day(from), day(to));
    as(FINANCE);
    const meta = `${longDay(day(from))} – ${longDay(day(to))}`;
    await screen.findByText(meta);
    const p = within(rowOf(meta)).getByText(pill);
    expect(p).toHaveClass(tone);
    expect(within(rowOf(meta)).getByText(`${nameOf(FINANCE)} approves for ${nameOf(FOUNDER)}`)).toBeInTheDocument();
  });
});

describe("edge R7: remove and who may manage", () => {
  it("cancelling the confirm keeps the delegation and shows no toast", async () => {
    await add("2027-01-04", "2027-01-10");
    as(FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: `Remove ${nameOf(FINANCE)} approves for ${nameOf(FOUNDER)}` }));
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText("Remove this delegation?")).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await stored()).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it("confirming removes only that row and shows 'Delegation removed.'", async () => {
    await add("2027-01-04", "2027-01-10");
    await add("2027-02-01", "2027-02-02", FINANCE, SOURCING);
    as(FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: `Remove ${nameOf(SOURCING)} approves for ${nameOf(FINANCE)}` }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Delegation removed."));
    expect((await stored()).map((d) => d.toUserId)).toEqual([FINANCE]);
    await waitFor(() => expect(screen.queryByText("1 Feb 2027 – 2 Feb 2027")).toBeNull());
    expect(screen.getByText("4 Jan 2027 – 10 Jan 2027")).toBeInTheDocument();
  });

  it.each([SOURCING, "usr-anil"])("%s sees the rows but no Delegate approvals and no Remove", async (id) => {
    await add("2027-01-04", "2027-01-10");
    as(id);
    expect(await screen.findByText("4 Jan 2027 – 10 Jan 2027")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delegate approvals" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("edge §7: the approvals page still has exactly one table", () => {
  it("with delegations listed, the section sits after the rules table and adds no table", async () => {
    await add("2027-01-04", "2027-01-10");
    localStorage.setItem(SESSION_KEY, FOUNDER);
    render(<ApprovalRulesPage />, { wrapper: AppProviders });
    const section = await screen.findByRole("region", { name: "Delegations" });
    await within(section).findByText("4 Jan 2027 – 10 Jan 2027");
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(within(section).queryByRole("table")).toBeNull();
    expect(screen.getByRole("table").compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
