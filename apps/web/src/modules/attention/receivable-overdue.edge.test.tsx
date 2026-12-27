// E26.11 edges: a business customer's late invoice in the attention list (AC1, AC4, R16). An invoice is 84,000 (100 tees at 800, 5%).
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OpenInvoice } from "@enzi/domain/finance/receivables";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { resetAll } from "@/src/data/local-store";
import { savePolicy } from "@/src/data/policies";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { cancelReceipt, saveReceipt, writeOff } from "../money/receivables/data";
import { issueCreditNote, issueTaxInvoice } from "../selling/tax-invoices/data";
import type { AttentionData, Person } from "./engine";
import { moneyItems, type MoneyData } from "./money-items";
import { NeedsAttention } from "./needs-attention";
import { useAttention } from "./use-attention";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/needs-attention" }));
vi.setConfig({ testTimeout: 60_000 });

const AT = "2026-12-19T04:30:00.000Z"; // 10:00 in India
const TODAY = "2026-12-19";
const founder: Person = { id: "usr-f", role: "founder", name: "F", status: "active" };
const fin: Person = { id: "usr-fin", role: "finance", name: "Fin", status: "active" };
const designer: Person = { id: "usr-d", role: "designer", name: "D", status: "active" };

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  resetAll();
});
afterEach(() => {
  resetAll();
  vi.useRealTimers();
});

describe("the items", () => {
  const open = (id: string, dueOn: string, openMinor = 8_400_000, customerId = "c1") => ({ id, number: `MH-B-${id}`, customerId, date: "2026-11-01", dueOn, openMinor }) as OpenInvoice;
  const items = (receivables: OpenInvoice[], { users = [founder, fin], today = TODAY }: { users?: Person[]; today?: string } = {}) =>
    moneyItems({ pos: [], users, supplierName: (id: string) => id, receivables, businesses: [{ id: "c1", name: "Sample Traders" }] } as unknown as AttentionData & MoneyData, today);

  it("30 days late is a warning and 31 critical, also over a year end; a changed limit moves the edge at once", async () => {
    const severity = (dueOn: string, today?: string) => items([open("1", dueOn)], { today }).map((i) => i.severity);
    expect([severity("2026-11-19"), severity("2026-11-18")]).toEqual([["warning"], ["critical"]]);
    expect([severity("2026-12-31", "2027-01-30"), severity("2026-12-31", "2027-01-31")]).toEqual([["warning"], ["critical"]]);
    expect(await savePolicy("money.overdueCriticalDays", 1, { role: "founder" })).toBeUndefined();
    expect([severity("2026-12-18"), severity("2026-12-17")]).toEqual([["warning"], ["critical"]]);
  });

  it("one item per late invoice, also two of one customer, down to one paisa; what is due later or paid stays out", () => {
    const list = items([open("1", "2026-12-07", 2_560_000), open("2", "2026-12-18", 1), open("3", TODAY), open("4", "2026-12-20"), open("5", "2026-12-01", 0)]);
    expect(list.map((i) => [i.title, i.recordId])).toEqual([["Sample Traders owes ₹25,600.00, 12 days late", "1"], ["Sample Traders owes ₹0.01, 1 day late", "2"]]);
    expect(new Set(list.map((i) => i.id)).size).toBe(2);
  });

  it("goes to active finance, else to the founder, never to somebody else (AC4)", () => {
    const owner = (users: Person[]) => items([open("1", "2026-12-18")], { users })[0]!.ownerId;
    expect(owner([designer, founder, fin])).toBe(fin.id);
    expect(owner([designer, founder, { ...fin, status: "inactive" }])).toBe(founder.id);
    expect(owner([designer, founder])).toBe(founder.id);
    expect(owner([designer])).toBe("");
  });
});

describe("with stored invoices, receipts and credit notes", () => {
  const finance = { user: { id: "usr-farah", name: "Farah Khan", role: "finance", status: "active" }, at: AT } as Ctx;
  const boss = { user: { id: "usr-sujith", name: "Sujith", role: "founder", status: "active" }, at: AT } as Ctx;
  let n = 0;
  const invoice = (dueOn: string, customerId = "bc-001") =>
    issueTaxInvoice({
      series: "B", locationId: "loc-bhiwandi", date: "2026-12-01", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
      lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 100, unitPrice: 800 }], refType: "business-delivery", refId: `BO-${++n}-1`, netPrices: true, customerId, dueOn,
    });
  const credit = (i: Awaited<ReturnType<typeof invoice>>, qty: number) => issueCreditNote(i, [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty, unitPrice: 800 }], TODAY);
  const receive = async (amountMinor: number, invoiceId?: string) => {
    const r = await saveReceipt({ customerId: "bc-001", on: TODAY, amountMinor, ledgerCode: "1100", allocations: invoiceId ? [{ invoiceId, amountMinor }] : [] }, finance);
    if (!r.ok) throw new Error(r.error);
    return r.receipt;
  };
  /** The late customer items as a freshly opened Today has them. */
  const late = async (userId = "usr-farah") => {
    localStorage.setItem(SESSION_KEY, userId);
    const { result, unmount } = renderHook(() => useAttention(), { wrapper: AppProviders });
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 15_000 });
    const titles = result.current.mine.filter((i) => i.kind === "receivable-overdue").map((i) => i.title);
    unmount();
    return titles;
  };

  it("due today is not late until midnight in India", async () => {
    await invoice(TODAY);
    vi.setSystemTime(new Date("2026-12-19T18:29:59.000Z"));
    expect(await late()).toEqual([]);
    vi.setSystemTime(new Date("2026-12-19T18:30:00.000Z")); // still the 19th in UTC
    expect(await late()).toEqual(["Sample Traders owes ₹84,000.00, 1 day late"]);
  });

  it("follows the money: part paid, credited, paid in full is gone, and a bounced cheque brings it back", async () => {
    const i = await invoice("2026-12-07");
    await receive(5_000_000, i.id);
    expect(await late()).toEqual(["Sample Traders owes ₹34,000.00, 12 days late"]);
    await credit(i, 10); // 8,400
    expect(await late()).toEqual(["Sample Traders owes ₹25,600.00, 12 days late"]);
    const last = await receive(2_560_000, i.id);
    expect(await late()).toEqual([]);
    expect((await cancelReceipt(last.id, "Bounced", finance)).ok).toBe(true);
    expect(await late()).toEqual(["Sample Traders owes ₹25,600.00, 12 days late"]);
  });

  it("everything back, or a write-off, clears its own invoice only; a cancelled write-off returns", async () => {
    const [a, b] = [await invoice("2026-12-07"), await invoice("2026-12-08", "bc-002")];
    await credit(a, 100);
    expect(await late()).toEqual(["Demo Retail Bengaluru owes ₹84,000.00, 11 days late"]);
    const w = await writeOff(b.id, "Closed down", boss);
    if (!w.ok) throw new Error(w.error);
    expect(await late()).toEqual([]);
    expect((await cancelReceipt(w.receipt.id, "Paid after all", boss)).ok).toBe(true);
    expect(await late()).toEqual(["Demo Retail Bengaluru owes ₹84,000.00, 11 days late"]);
  });

  it("finance finds it under Customer invoices overdue, linked to the invoice; support never has it", async () => {
    const i = await invoice("2026-12-07");
    expect(await late("usr-neha")).toEqual([]);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<NeedsAttention />, { wrapper: AppProviders });
    const link = await screen.findByRole("link", { name: /Sample Traders owes ₹84,000\.00, 12 days late/ }, { timeout: 15_000 });
    expect(link.getAttribute("href")).toContain(i.id);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "What" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Customer invoices overdue" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: /owes ₹/ })).toHaveLength(1));
  });
});
