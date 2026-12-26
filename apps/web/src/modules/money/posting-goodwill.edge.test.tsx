// E35.3 edges (R11): goodwill through the real hook, the real posting run and a real till sale. Amounts by hand, in paise.
import { storeCreditCheck } from "@enzi/domain/finance/liabilities";
import { trialBalance, type Journal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { skusOf } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import { onHand } from "@enzi/domain/stock/ledger";
import { act, renderHook } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { creditRepo, customerRepo, useGiveGoodwill } from "../selling/customers/data";
import { sessionRepo, useSell } from "../selling/till/data";
import { ledgerRepo } from "../stock/ledger/data";
import { styleRepo } from "../stock/styles/data";
import { journalRepo } from "./data";
import { loadPostingData, pendingPostings, postNewEvents } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const ALL = { pageSize: 100_000 } as const;
const BANDRA = "loc-store-bandra";
const GUEST = "cus-040"; // not a member, no credit in the demo data

const journals = async () => (await journalRepo.list(ALL)).items as unknown as Journal[];
const credits = async () => (await creditRepo.list(ALL)).items;
const lines = (j: Pick<Journal, "lines"> | undefined) => j?.lines.map((l) => [l.account, l.debit, l.credit]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const pending = async () => pendingPostings(await loadPostingData());
const from = (id: string) => (j: { source: Journal["source"] }) => j.source !== "manual" && j.source.id === id;
/** Account 2400 against what the customers hold. */
const check = async () => storeCreditCheck(trialBalance((await journals()).filter((j) => j.companyId === "co-in"), { companyId: "co-in", from: "2026-04-01", to: "2026-12-31" }), await credits());
const founder = () => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return renderHook(() => ({ give: useGiveGoodwill(), sell: useSell() }), { wrapper: AppProviders }).result.current;
};
const ordinary = (customerId: string, amount: number, ref: string, kind: "issue" | "spend" = "issue") => creditRepo.create({ at: "2026-12-11", customerId, kind, amount, ref });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:promotions", "[]");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => vi.useRealTimers());

it("demo credit written before this story still leaves customer advances: Dr 2300 / Cr 2400", async () => {
  const { drafts } = await pending();
  // cr-007 and cr-004 of the demo data: 500 on 20 Nov, 999.50 on 18 Nov. The first is called goodwill only in its reference.
  expect(lines(drafts.find(from("demo-goodwill-001")))).toEqual([["2300", 50_000, 0], ["2400", 0, 50_000]]);
  expect(lines(drafts.find(from("demo-refund-003")))).toEqual([["2300", 99_950, 0], ["2400", 0, 99_950]]);
  expect(drafts.flatMap((d) => d.lines).filter((l) => l.account === "6010")).toEqual([]);
});

it("a gift waits as one draft next to ordinary credit, adds no exception, posts once and is not offered again", async () => {
  const before = await pending();
  const { give } = founder();
  await act(() => give({ customerId: GUEST, amount: 500, reason: "Late parcel" }));
  await ordinary(GUEST, 40, "RTO-000001");
  await act(() => give({ customerId: "cus-033", amount: 100.25, reason: "Torn seam" }));

  const after = await pending();
  expect(after.exceptions).toEqual(before.exceptions);
  expect(after.drafts).toHaveLength(before.drafts.length + 3);

  await postNewEvents(finance);
  const posted = await journals();
  const of = (id: string) => posted.filter(from(id)).map((j) => [j.companyId, j.date, lines(j)]);
  expect(of("GW-000001")).toEqual([["co-in", "2026-12-11", [["2400", 0, 50_000], ["6010", 50_000, 0]]]]);
  expect(of("GW-000002")).toEqual([["co-in", "2026-12-11", [["2400", 0, 10_025], ["6010", 10_025, 0]]]]);
  expect(of("RTO-000001")).toEqual([["co-in", "2026-12-11", [["2300", 4_000, 0], ["2400", 0, 4_000]]]]);
  expect((await postNewEvents(finance)).posted).toBe(0);
});

it("the worked example: 500 goodwill, then a shirt for 1,050 with 500 credit and 550 cash; 2400 equals the customers' credit", async () => {
  // A shirt in stock at Bandra, priced at 1,050 for everyone.
  const moves = (await ledgerRepo.list(ALL)).items;
  const styles = (await styleRepo.list(ALL)).items;
  const shirt = styles.flatMap((s) => skusOf(s).map((k) => ({ id: k.id, style: s }))).find((k) => k.style.hsn === "6109" && onHand(moves, { skuId: k.id, locationId: BANDRA, state: "ready", ownerId: "co-in" }) > 0)!;
  await styleRepo.update(shirt.style.id, { mrp: 1050, memberPrice: undefined });
  await sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T03:30:00.000Z", openedBy: "x", float: 2000, status: "open" });

  const { give, sell } = founder();
  await act(() => give({ customerId: GUEST, amount: 500, reason: "Late parcel" }));
  await act(() => give({ customerId: "cus-033", amount: 100.25, reason: "Torn seam" }));
  await ordinary("cus-001", 40, "RTO-000001");
  const customer = (await customerRepo.get(GUEST)) as unknown as Customer;
  const buy = (credit: number) => act(() => sell({ storeId: BANDRA, lines: [{ skuId: shirt.id, qty: 1 }], tenders: [{ method: "store-credit", amount: credit }, { method: "cash", amount: 1050 - credit }], customer }));
  expect(await buy(501)).toEqual({ ok: false, error: "Only ₹500.00 store credit available" });
  const sold = await buy(500);
  if (!sold.ok) throw new Error(sold.error);

  await postNewEvents(finance);
  const sale = (await journals()).filter(from(sold.invoice.id));
  expect(sale.map(lines)).toEqual([[["1120", 55_000, 0], ["2200", 0, 2_500], ["2210", 0, 2_500], ["2400", 50_000, 0], ["4000", 0, 100_000]]]);

  // Demo data: 1,500 + 2,499 before the books start on 1 Nov (never posted); 999.50 + 2,999 + 500 - 500 after.
  // Here: + 500 + 100.25 + 40 - 500. Customers hold 8,137.75, of which 3,999 is from before the start.
  expect(await check()).toEqual({ gl: 413_875, subledger: 813_775, difference: -399_900 });
});
