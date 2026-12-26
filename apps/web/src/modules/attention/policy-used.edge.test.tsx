// E36.3 edges: the attention list, contract screens and the books after a policy change.
import { POLICIES, type PolicyKey } from "@enzi/domain/policy";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { AUDIT_KEY, resetAll } from "@/src/data/local-store";
import { POLICIES_KEY, savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { notifySessionChange } from "@/src/data/users";
import { ContractForm } from "../buying/contracts/contract-form";
import { ContractsList } from "../buying/contracts/contracts-list";
import { SupplierDetail } from "../buying/suppliers/supplier-detail";
import { loadPostingData, pendingPostings } from "../money/posting";
import { buildAttention, type AttentionData, type Person } from "./engine";
import { useAttention } from "./use-attention";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/" }));

const save = (key: PolicyKey, value: number) => act(async () => expect(await savePolicy(key, value, { role: "founder" })).toBeUndefined());
const back = (key: PolicyKey) => save(key, POLICIES[key].default);
const plus = (day: string, n: number) => new Date(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// resetAll clears the stored policies, so every test starts and ends at the defaults.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  resetAll();
  vi.useRealTimers();
});

describe("the rules behind the attention list", () => {
  const founder: Person = { id: "usr-f", role: "founder", name: "F", status: "active" };
  const today = "2026-12-10";
  const build = (over: object) =>
    buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: [founder], supplierName: () => "Sup", ...over } as unknown as AttentionData, founder, today);
  const order = (paidAt: string) => ({ orders: [{ id: "o1", number: "ENZ-1", lines: [{ reservedQty: 1 }], payment: { paidAt, amount: 100 } }] });
  const bill = (dueDate: string) => ({ payables: [{ id: "i1", number: "INV-1", supplierId: "s1", poId: "p1", dueDate, status: "approved", currency: "INR", totalMinor: 100 }] });

  it("ship-within: late on the last allowed day, not the day before; 1 is written '1 day'", async () => {
    await save("selling.shipWithinDays", 5);
    expect(build(order("2026-12-05"))).toMatchObject([{ kind: "shipment-late", dueAt: today }]);
    expect(build(order("2026-12-06"))).toEqual([]);
    await save("selling.shipWithinDays", 1);
    expect(build(order("2026-12-09"))[0].body).toBe("Reserved pieces should leave within 1 day of payment. Pick, pack and ship them.");
    expect(build(order("2026-12-10"))).toEqual([]);
  });

  it("overdue bills: a warning on the last allowed day, critical the day after", async () => {
    await save("money.overdueCriticalDays", 1);
    expect([build(bill("2026-12-09"))[0].severity, build(bill("2026-12-08"))[0].severity]).toEqual(["warning", "critical"]);
    await save("money.overdueCriticalDays", 45);
    expect([build(bill(plus(today, -45)))[0].severity, build(bill(plus(today, -46)))[0].severity]).toEqual(["warning", "critical"]);
  });
});

describe("open screens follow a change without a reload", () => {
  it("the attention list: claim, count, contract, ship-within and overdue; the defaults bring the first list back", async () => {
    const { result } = renderHook(() => useAttention(), { wrapper: AppProviders });
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 10_000 });
    const list = () => result.current.all.map(({ id, dueAt, severity, body }) => ({ id, dueAt, severity, body }));
    const kind = (k: string) => result.current.all.filter((i) => i.kind === k);
    const due = (k: string) => kind(k).map((i) => i.dueAt);
    const first = list();
    for (const k of ["shipment-late", "receipt-claim", "count-difference", "contract-expiring"]) expect(kind(k).length, `${k} in the demo data`).toBeGreaterThan(0);

    const claims = due("receipt-claim");
    await save("buying.claimWithinDays", 10);
    expect(due("receipt-claim")).toEqual(claims.map((d) => plus(d, 7)));
    const counts = due("count-difference");
    await save("stock.countDecideDays", 1);
    expect(due("count-difference")).toEqual(counts.map((d) => plus(d, -1)));
    const contracts = kind("contract-expiring").length;
    await save("buying.contractExpiringDays", 365);
    expect(kind("contract-expiring").length).toBeGreaterThan(contracts);
    await save("selling.shipWithinDays", 30);
    expect(kind("shipment-late").every((i) => i.body.includes("within 30 days"))).toBe(true);
    expect(kind("shipment-late").length).toBeLessThan(first.filter((i) => i.id.endsWith("-shipment-late")).length);

    for (const key of ["buying.claimWithinDays", "stock.countDecideDays", "buying.contractExpiringDays", "selling.shipWithinDays"] as const) await back(key);
    expect(list()).toEqual(first);
  });

  it("contracts: the list's rows, the form and the supplier's page; a stored value that is not allowed means 60 days", async () => {
    render(<><ContractsList /><ContractForm /><SupplierDetail id="sup-shree" /></>, { wrapper: AppProviders });
    // Ends 31 Dec, 21 days ahead.
    const row = async () => within(await screen.findByRole("table", { name: /of 7 contracts/ })).getAllByRole("row").find((r) => r.textContent?.includes("31 Dec 2026"))!;
    const onSupplier = async () => (await screen.findByText(/^Ends 31 Dec 2026/)).textContent;
    await waitFor(async () => expect(await row()).toHaveTextContent("21 days left"));
    expect(await onSupplier()).toMatch(/expiring$/);

    await save("buying.contractExpiringDays", 20);
    expect(await row()).not.toHaveTextContent("days left");
    expect(await onSupplier()).toMatch(/active$/);
    expect(screen.getByText("No contract ends in the next 20 days.")).toBeInTheDocument();
    expect(screen.getByText("We remind the owner 20 days before it ends.")).toBeInTheDocument();
    await save("buying.contractExpiringDays", 1);
    expect(screen.getByText("We remind the owner 1 day before it ends.")).toBeInTheDocument();

    act(() => {
      localStorage.setItem(POLICIES_KEY, localStorage.getItem(POLICIES_KEY)!.replace('"value":1', '"value":-1'));
      notifySessionChange();
    });
    expect(screen.getByText("We remind the owner 60 days before it ends.")).toBeInTheDocument();
    expect(await row()).toHaveTextContent("21 days left");
  });
});

it("changing all 15 policies writes only the policies and the audit trail, and no entry waiting for the books moves", async () => {
  const books = async () => JSON.stringify(pendingPostings(await loadPostingData()));
  const stored = () => Object.fromEntries(Object.entries({ ...localStorage }).filter(([k]) => k !== POLICIES_KEY && k !== AUDIT_KEY));
  const before = { books: await books(), stored: stored() };
  for (const key of Object.keys(POLICIES) as PolicyKey[]) await save(key, POLICIES[key].max);
  expect(JSON.parse(localStorage.getItem(POLICIES_KEY)!)).toHaveLength(15);
  expect(await books()).toBe(before.books);
  expect(stored()).toEqual(before.stored);
});
