// E38.4 edges: an overdue jobber bill through the real useAttention (repositories, terms, runs, roles, loading), not only moneyItems.
import { formatMinor } from "@enzi/domain/finance/money";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { approveBill, jobberBillRepo } from "../buying/jobber-bills/data";
import { ALL_ROWS } from "../buying/purchase-orders/data";
import { supplierRepo } from "../buying/suppliers/data";
import { createRun, runRepo } from "../money/payment-runs/data";
import { NeedsAttention } from "./needs-attention";
import { useAttention } from "./use-attention";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/needs-attention" }));

const ctx: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" };

/** A bill of 1 Dec 2026: ₹40,000 + 5% = ₹42,000. Threadline is on Net 30 days, so it is due on 31 Dec 2026. */
const recorded = (over: Partial<JobberBill> = {}) =>
  jobberBillRepo.create({
    number: "JB-000001",
    supplierId: "sup-threadline",
    companyId: "co-in",
    supplierRef: "TE-1",
    billDate: "2026-12-01",
    taxPct: 5,
    lines: [{ orderId: "o1", orderNumber: "MO-1", jobId: "j1", challan: "JWC-1", stage: "Embroidery", qty: 100, rate: 400 }],
    status: "recorded",
    history: [],
    ...over,
  });
const approve = async (id: string) => {
  const r = await approveBill(id, ctx);
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};
const approved = async () => approve((await recorded()).id);

const setNow = (at: string) => vi.setSystemTime(new Date(at.length === 10 ? `${at}T12:00:00+05:30` : at));
/** What the hook gives `userId` at `at` (a day in India, or an exact moment). */
const open = async (at: string, userId = "usr-farah") => {
  setNow(at);
  localStorage.setItem(SESSION_KEY, userId);
  const view = renderHook(() => ({ ...useAttention(), qc: useQueryClient() }), { wrapper: AppProviders });
  await waitFor(() => expect(view.result.current.loading).toBe(false), { timeout: 10_000 });
  return view;
};
const overdue = async (at: string, userId?: string) => {
  const view = await open(at, userId);
  const items = view.result.current.all.filter((i) => i.kind === "payment-overdue");
  view.unmount();
  return items;
};
const bills = async (at: string) => (await overdue(at)).filter((i) => i.ref.startsWith("JB-"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  vi.restoreAllMocks();
  resetAll();
  vi.useRealTimers();
});

describe("when a jobber bill is late (AC 2)", () => {
  it("due today: nothing; due yesterday: one item for finance, at the net, that opens the jobber bills page", async () => {
    const bill = await approved();
    expect(await bills("2026-12-31")).toEqual([]);
    const items = await bills("2027-01-01");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ownerId: "usr-farah",
      recordId: bill.id,
      dueAt: "2026-12-31",
      severity: "warning",
      title: "Threadline Embroidery Tiruppur jobber bill JB-000001 is 1 day overdue",
      recordHref: "/buying/jobber-bills",
      actions: [{ label: "Open jobber bills", href: "/buying/jobber-bills" }],
    });
    // ₹42,000 less TDS of 2% on ₹40,000.
    expect(items[0].detail).toContain(formatMinor(4_120_000, "INR"));
  });

  it("the day turns at midnight in India, not in UTC", async () => {
    await approved();
    expect(await bills("2026-12-31T18:29:00Z")).toEqual([]);
    expect(await bills("2026-12-31T18:31:00Z")).toHaveLength(1);
  });
});

describe("which bills count (AC 3)", () => {
  it("a recorded bill never appears however late; approving it brings it in", async () => {
    const bill = await recorded();
    expect(await bills("2027-06-30")).toEqual([]);
    await approve(bill.id);
    expect((await bills("2027-06-30")).map((i) => i.recordId)).toEqual([bill.id]);
  });

  it("a run that holds it takes it off in every live or paid state; a cancelled run gives it back", async () => {
    const bill = await approved();
    const made = await createRun({ companyId: "co-sg", currency: "INR", payDate: "2027-01-05", items: [{ supplierId: "sup-threadline", invoiceIds: [bill.id], creditNoteIds: [] }] }, ctx);
    if (!made.ok) throw new Error(made.error);
    for (const status of ["draft", "approved", "file-generated", "paid"] as const) {
      await runRepo.update(made.id, { status });
      expect(await bills("2027-01-05"), status).toEqual([]);
    }
    await runRepo.update(made.id, { status: "cancelled" });
    expect(await bills("2027-01-05")).toHaveLength(1);
  });

  it("goes from an open screen once the bill is paid", async () => {
    const bill = await approved();
    const { result } = await open("2027-01-05");
    const shown = () => result.current.all.some((i) => i.recordId === bill.id);
    expect(shown()).toBe(true);
    await jobberBillRepo.update(bill.id, { paidIn: "PMT-SG-0009" });
    await act(() => result.current.qc.invalidateQueries({ queryKey: ["jobber-bills"] }));
    await waitFor(() => expect(shown()).toBe(false));
  });
});

describe("critical after the policy's days (AC 4)", () => {
  it("default 30: a warning on day 30, critical on day 31", async () => {
    await approved();
    expect(await bills("2027-01-30")).toMatchObject([{ severity: "warning", title: expect.stringMatching(/ is 30 days overdue$/) }]);
    expect(await bills("2027-01-31")).toMatchObject([{ severity: "critical", title: expect.stringMatching(/ is 31 days overdue$/) }]);
  });

  it("a changed policy moves the limit: with 5, a warning on day 5 and critical on day 6", async () => {
    await approved();
    expect(await savePolicy("money.overdueCriticalDays", 5, { role: "founder" })).toBeUndefined();
    expect((await bills("2027-01-05")).map((i) => i.severity)).toEqual(["warning"]);
    expect((await bills("2027-01-06")).map((i) => i.severity)).toEqual(["critical"]);
  });
});

describe("the MSME pay-by date (AC 5)", () => {
  it.each(["micro", "small"] as const)("a %s jobber on Net 90 days is late after 45 days", async (msme) => {
    await supplierRepo.update("sup-threadline", { msme, paymentTerms: "Net 90 days" });
    await approved();
    // 1 Dec + 45 days = 15 Jan.
    expect(await bills("2027-01-15")).toEqual([]);
    expect(await bills("2027-01-16")).toMatchObject([{ dueAt: "2027-01-15", title: expect.stringMatching(/ is 1 day overdue$/) }]);
  });

  it("a medium jobber keeps the full 90 days", async () => {
    await supplierRepo.update("sup-threadline", { msme: "medium", paymentTerms: "Net 90 days" });
    await approved();
    // 1 Dec + 90 days = 1 Mar.
    expect(await bills("2027-03-01")).toEqual([]);
    expect(await bills("2027-03-02")).toMatchObject([{ dueAt: "2027-03-01" }]);
  });
});

describe("supplier invoices are unchanged (AC 6)", () => {
  it("the seeded late invoice keeps its text, link and id, with and without a late bill beside it", async () => {
    const before = await overdue("2027-01-01");
    const name = (await supplierRepo.get("sup-packcraft"))!.name;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({
      id: "payment-overdue-inv-000004",
      title: `${name} invoice INV-000004 is 1 day overdue`,
      recordHref: "/buying/invoices/view?id=inv-000004",
      actions: [{ label: "Open the invoice", variant: "primary", href: "/buying/invoices/view?id=inv-000004" }],
    });
    await approved();
    const after = await overdue("2027-01-01");
    expect(after).toHaveLength(2);
    expect(after.filter((i) => i.ref.startsWith("INV-"))).toEqual(before);
  });
});

describe("who sees it", () => {
  it.each([
    ["finance", "usr-farah", true],
    ["the founder", "usr-sujith", true],
    ["the auditor", "usr-anil", true],
    ["sourcing", "usr-aditi", false],
    ["a designer", "usr-kabir", false],
  ])("%s: on their own list", async (_who, userId, sees) => {
    await approved();
    const { result } = await open("2027-01-01", userId);
    expect(result.current.user.id).toBe(userId);
    expect(result.current.mine.some((i) => i.ref === "JB-000001")).toBe(sees);
  });

  it("Needs attention shows it to finance as a link to the jobber bills page", async () => {
    await approved();
    setNow("2027-01-01");
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<NeedsAttention />, { wrapper: AppProviders });
    const link = await screen.findByRole("link", { name: /jobber bill JB-000001 is 1 day overdue/ }, { timeout: 10_000 });
    expect(link).toHaveAttribute("href", "/buying/jobber-bills");
    expect(link).toHaveTextContent("Payment overdue");
    expect(link).toHaveTextContent("Farah Khan");
  });
});

it("stays loading while only the bills are unread, then shows the late bill", async () => {
  await approved();
  setNow("2027-01-01");
  localStorage.setItem(SESSION_KEY, "usr-farah");
  const list = jobberBillRepo.list.bind(jobberBillRepo);
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  // Only the list useAttention reads waits; the posting data reads the bills with another query.
  vi.spyOn(jobberBillRepo, "list").mockImplementation(async (q) => {
    if (q === ALL_ROWS) await gate;
    return list(q);
  });
  const { result } = renderHook(() => ({ ...useAttention(), reading: useIsFetching() }), { wrapper: AppProviders });
  await waitFor(() => expect(result.current.reading).toBe(1), { timeout: 10_000 });
  expect(result.current.loading).toBe(true);
  await act(async () => release());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.mine.some((i) => i.ref === "JB-000001")).toBe(true);
});
