// S3.3.6 edge cases: closing and reviewing till sessions (rights, differences, reasons, double clicks), the list chips per role, the view.
import { skusOf, type Style } from "@enzi/domain/product/style";
import { TENDER_METHODS, type Amounts } from "@enzi/domain/sales/till";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import SessionsRoute from "@/app/(console)/selling/till-sessions/page";
import { ALL, hasDifference, saleRepo, sessionRepo, useCloseSession, useOpenSession, useReviewSession, useSell } from "./data";
import { CloseDialog } from "./close-dialog";
import { SessionsList } from "./sessions-list";
import { SessionView } from "./session-view";
import { TillPage } from "./till-page";

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store, Bandra
const FARAH = "usr-farah"; // finance
const ANIL = "usr-anil"; // auditor
const NEHA = "usr-neha"; // support
const RAJESH = "usr-rajesh"; // warehouse
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const BANDRA_OPEN = "ses-seed-14";
const KHAN_SHORT = "ses-seed-13";
const NOT_FOUND = "We can't find that till session";
const zero: Amounts = { cash: 0, card: 0, "store-credit": 0, points: 0 };
const even: Amounts = { ...zero, cash: 2000 }; // ses-seed-14: float 2000, no sales
const styles = seedStyles as never as Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeEach(() => {
  localStorage.clear();
  nav.query = "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T12:30:00.000Z") });
});
afterEach(() => vi.useRealTimers());

const hooks = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ close: useCloseSession(), review: useReviewSession(), open: useOpenSession(), sell: useSell() }), { wrapper: AppProviders }).result.current;
};
const get = async (id: string) => (await sessionRepo.get(id))!;
async function stocked(store: string) {
  const moves = (await ledgerRepo.list({ pageSize: 100_000 })).items;
  const hit = allSkus.find((k) => onHand(moves, { skuId: k.id, locationId: store, state: "ready", ownerId: "co-in" }) >= 2);
  if (!hit) throw new Error(`no stocked SKU at ${store}`);
  return hit;
}

describe("closing", () => {
  it.each(TENDER_METHODS.map((m) => [m]))("a 1-paisa difference in %s needs a reason; with one it closes and is a difference", async (m) => {
    const { close } = hooks(PRIYA);
    const counted = { ...even, [m]: m === "cash" ? 1999.99 : 0.01 };
    expect(await close(BANDRA_OPEN, counted)).toEqual({ ok: false, error: "Counted and expected differ: give a reason" });
    expect((await get(BANDRA_OPEN)).status).toBe("open");
    const res = await close(BANDRA_OPEN, counted, "Miscounted a coin");
    expect(res).toMatchObject({ ok: true, session: { status: "closed", differenceReason: "Miscounted a coin", counted, expected: even } });
    expect(hasDifference(await get(BANDRA_OPEN))).toBe(true);
  });

  it("counted equal to expected closes with no reason stored, even if one was typed", async () => {
    const res = await hooks(PRIYA).close(BANDRA_OPEN, even, "typed before fixing the count");
    expect(res.ok).toBe(true);
    const s = await get(BANDRA_OPEN);
    expect(s).toMatchObject({ status: "closed", closedBy: "Priya Nair", closedAt: "2026-12-11T12:30:00.000Z", counted: even, expected: even });
    expect("differenceReason" in s).toBe(false);
    expect(hasDifference(s)).toBe(false);
  });

  it.each([[""], ["   "], ["\n\t"]])("a whitespace reason %j for a difference is refused and nothing changes", async (reason) => {
    const before = await get(BANDRA_OPEN);
    expect(await hooks(PRIYA).close(BANDRA_OPEN, { ...even, cash: 1800 }, reason)).toMatchObject({ ok: false, error: expect.stringContaining("give a reason") });
    expect(await get(BANDRA_OPEN)).toEqual(before);
  });

  it("a reason is stored trimmed", async () => {
    await hooks(PRIYA).close(BANDRA_OPEN, { ...even, cash: 1800 }, "  Float short  ");
    expect((await get(BANDRA_OPEN)).differenceReason).toBe("Float short");
  });

  it.each([
    ["negative", -1],
    ["NaN", Number.NaN],
    ["a tenth of a paisa", 2000.001],
    ["infinity", Number.POSITIVE_INFINITY],
  ])("a %s count is refused and nothing changes", async (_, cash) => {
    const before = await get(BANDRA_OPEN);
    expect(await hooks(PRIYA).close(BANDRA_OPEN, { ...even, cash }, "reason")).toMatchObject({ ok: false });
    expect(await get(BANDRA_OPEN)).toEqual(before);
  });

  it("a double click closes once: both get the same closed session", async () => {
    const { close } = hooks(PRIYA);
    const spy = vi.spyOn(sessionRepo, "update");
    const [a, b] = await Promise.all([close(BANDRA_OPEN, even), close(BANDRA_OPEN, even)]);
    expect(a).toEqual(b);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("closing again later is refused and keeps the first count", async () => {
    const { close } = hooks(PRIYA);
    await close(BANDRA_OPEN, even);
    const first = await get(BANDRA_OPEN);
    expect(await close(BANDRA_OPEN, { ...even, cash: 10 }, "again")).toEqual({ ok: false, error: "Only an open till session can be closed" });
    expect(await get(BANDRA_OPEN)).toEqual(first);
  });

  it("a store user cannot close another store's open session, nor the seeded Khan Market one", async () => {
    const khan = await sessionRepo.create({ storeId: KHAN, openedAt: "2026-12-11T04:30:00.000Z", openedBy: "Sujith", float: 1000, status: "open" });
    const { close } = hooks(PRIYA);
    expect(await close(khan.id, { ...zero, cash: 1000 })).toEqual({ ok: false, error: "You can close only your own store's till" });
    expect(await close(KHAN_SHORT, { ...zero, cash: 2000 })).toMatchObject({ ok: false });
    expect((await get(khan.id)).status).toBe("open");
    expect((await get(KHAN_SHORT)).status).toBe("closed");
  });

  it.each([
    ["finance", FARAH],
    ["auditor", ANIL],
    ["support", NEHA],
    ["warehouse", RAJESH],
  ])("%s cannot close a till", async (_, user) => {
    expect(await hooks(user).close(BANDRA_OPEN, even)).toMatchObject({ ok: false });
    expect((await get(BANDRA_OPEN)).status).toBe("open");
  });

  it("the founder closes any store's till; an unknown session id says it cannot be found", async () => {
    const { close } = hooks(FOUNDER);
    expect((await close(BANDRA_OPEN, even)).ok).toBe(true);
    expect(await close("ses-nope", even)).toEqual({ ok: false, error: NOT_FOUND });
  });

  it("expected counts the session's sales: cash = float + cash − change, card = card tenders", async () => {
    const sku = await stocked(BANDRA);
    const { sell, close } = hooks(PRIYA);
    const a = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "cash", amount: sku.style.mrp + 100 }] });
    const b = await sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: sku.style.mrp }] });
    expect(a.ok && b.ok && a.sale.sessionId === BANDRA_OPEN && b.sale.sessionId === BANDRA_OPEN).toBe(true);
    const expected = { ...zero, cash: 2000 + sku.style.mrp, card: sku.style.mrp };
    const res = await close(BANDRA_OPEN, expected);
    expect(res).toMatchObject({ ok: true, session: { expected, counted: expected } });
    expect(hasDifference(await get(BANDRA_OPEN))).toBe(false);
  });

  it("after closing, a sale is refused until a new session is opened; then it lands in the new one", async () => {
    const sku = await stocked(BANDRA);
    const { close, sell, open } = hooks(PRIYA);
    await close(BANDRA_OPEN, even);
    const sales = (await saleRepo.list(ALL)).total;
    const input = { storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card" as const, amount: sku.style.mrp }] };
    expect(await sell(input)).toEqual({ ok: false, error: "Open a till session before selling" });
    expect((await saleRepo.list(ALL)).total).toBe(sales);
    const fresh = await open(BANDRA, 1500);
    if (!fresh.ok) throw new Error(fresh.error);
    const res = await sell(input);
    expect(res.ok && res.sale.sessionId).toBe(fresh.session.id);
  });
});

describe("reviewing", () => {
  it("an open session cannot be reviewed", async () => {
    expect(await hooks(FARAH).review(BANDRA_OPEN, "Looks fine")).toEqual({ ok: false, error: "Only a closed till session can be reviewed" });
    expect((await get(BANDRA_OPEN)).status).toBe("open");
  });

  it.each([[""], ["   "], ["\n"]])("a blank note %j is refused and nothing changes", async (note) => {
    const before = await get(KHAN_SHORT);
    expect(await hooks(FARAH).review(KHAN_SHORT, note)).toEqual({ ok: false, error: "Write a review note" });
    expect(await get(KHAN_SHORT)).toEqual(before);
  });

  it("finance reviews once with a trimmed note; a second review is refused and keeps the first", async () => {
    const { review } = hooks(FARAH);
    const res = await review(KHAN_SHORT, "  Checked with the store  ");
    expect(res).toMatchObject({ ok: true, session: { status: "reviewed", reviewNote: "Checked with the store", reviewedBy: "Farah Khan", differenceReason: "Change given twice" } });
    expect(await review(KHAN_SHORT, "again")).toEqual({ ok: false, error: "Only a closed till session can be reviewed" });
    expect((await get(KHAN_SHORT)).reviewNote).toBe("Checked with the store");
    expect(hasDifference(await get(KHAN_SHORT))).toBe(true); // a reviewed short is still under Difference
  });

  it("a double click on Review reviews once", async () => {
    const { review } = hooks(FOUNDER);
    const spy = vi.spyOn(sessionRepo, "update");
    const [a, b] = await Promise.all([review(KHAN_SHORT, "ok"), review(KHAN_SHORT, "ok")]);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it.each([
    ["store", PRIYA],
    ["auditor", ANIL],
    ["support", NEHA],
    ["warehouse", RAJESH],
  ])("%s cannot review", async (_, user) => {
    expect(await hooks(user).review(KHAN_SHORT, "ok")).toMatchObject({ ok: false });
    expect((await get(KHAN_SHORT)).status).toBe("closed");
  });

  it("an unknown session id says it cannot be found", async () => {
    expect(await hooks(FARAH).review("ses-nope", "ok")).toEqual({ ok: false, error: NOT_FOUND });
  });

  it("the store closes, then finance reviews: open → closed → reviewed", async () => {
    await hooks(PRIYA).close(BANDRA_OPEN, even);
    expect((await hooks(FARAH).review(BANDRA_OPEN, "Fine")).ok).toBe(true);
    expect(await get(BANDRA_OPEN)).toMatchObject({ status: "reviewed", closedBy: "Priya Nair", reviewedBy: "Farah Khan" });
  });
});

describe("sessions list", () => {
  const chip = async (name: string) => fireEvent.click(await screen.findByRole("radio", { name }));

  it.each([
    ["Waiting for review", 1],
    ["Open", 1],
    ["Difference", 1],
    ["Reviewed", 12],
    ["All", 14],
  ])("the %s chip shows %i of the 14 seeded sessions", async (name, n) => {
    renderAs(<SessionsList />, FARAH);
    await chip(name);
    expect(await screen.findByText(`${n} of 14 till sessions`)).toBeInTheDocument();
  });

  it("starts on Waiting for review with the Khan Market short: -₹200 cash difference", async () => {
    renderAs(<SessionsRoute />, FOUNDER);
    expect(await screen.findByRole("radio", { name: "Waiting for review" })).toBeChecked();
    const link = await screen.findByRole("link", { name: "Delhi Khan Market store" });
    expect(link).toHaveAttribute("href", expect.stringContaining(`/selling/till-sessions/view?id=${KHAN_SHORT}`));
    const row = link.closest("tr")!;
    expect(row).toHaveTextContent("₹2,000.00");
    expect(row).toHaveTextContent("₹1,800.00");
    expect(row).toHaveTextContent(/-₹200\.00|₹-200\.00/);
  });

  it("a session closed with a 1-paisa card difference shows under Difference though the cash difference is zero", async () => {
    await hooks(PRIYA).close(BANDRA_OPEN, { ...even, card: 0.01 }, "card slip");
    renderAs(<SessionsList />, FARAH);
    await chip("Difference");
    expect(await screen.findByText("2 of 14 till sessions")).toBeInTheDocument();
    await chip("Waiting for review");
    expect(await screen.findByText("2 of 14 till sessions")).toBeInTheDocument();
    await chip("Open");
    expect(await screen.findByText("No till session matches this filter.")).toBeInTheDocument();
  });

  it("the store user sees only Bandra: nothing waiting, 1 open, 5 in all, no Khan Market link", async () => {
    renderAs(<SessionsList />, PRIYA);
    expect(await screen.findByText("0 of 5 till sessions")).toBeInTheDocument();
    await chip("Open");
    expect(await screen.findByText("1 of 5 till sessions")).toBeInTheDocument();
    await chip("All");
    expect(await screen.findByText("5 of 5 till sessions")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Delhi Khan Market store" })).not.toBeInTheDocument();
  });

  it.each([
    ["founder", FOUNDER],
    ["finance", FARAH],
    ["auditor", ANIL],
    ["support", NEHA],
    ["warehouse", RAJESH],
  ])("%s sees every store's sessions", async (_, user) => {
    renderAs(<SessionsList />, user);
    await chip("All");
    expect(await screen.findByText("14 of 14 till sessions")).toBeInTheDocument();
  });
});

describe("session view", () => {
  it.each([["ses-nope"], ["sale-seed-01"]])("an unknown id %j says it cannot be found, with a way back", async (id) => {
    renderAs(<SessionView id={id} />, FOUNDER);
    expect(await screen.findByText("We can't find that till session.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to till sessions" })).toHaveAttribute("href", "/selling/till-sessions");
  });

  it("a store user opening another store's reviewed session gets the same not-found, and sees their own", async () => {
    const { unmount } = renderAs(<SessionView id="ses-seed-05" />, PRIYA); // Khan Market, reviewed
    expect(await screen.findByText("We can't find that till session.")).toBeInTheDocument();
    unmount();
    renderAs(<SessionView id={BANDRA_OPEN} />, PRIYA);
    expect(await screen.findByText("No sales in this session.")).toBeInTheDocument();
  });

  it("an open session shows expected but no count, and no Review form even for finance", async () => {
    renderAs(<SessionView id={BANDRA_OPEN} />, FARAH);
    const cash = (await screen.findByText("Cash", { selector: "td" })).closest("tr")!;
    expect(within(cash).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Cash", "₹2,000.00", "-", "-"]);
    expect(screen.queryByLabelText("Review note")).not.toBeInTheDocument();
  });

  it("the store user sees no Review form on their own closed session", async () => {
    await hooks(PRIYA).close(BANDRA_OPEN, { ...even, cash: 1999.99 }, "a coin");
    renderAs(<SessionView id={BANDRA_OPEN} />, PRIYA);
    expect(await screen.findByText("Reason for the difference: a coin")).toBeInTheDocument();
    expect(screen.queryByLabelText("Review note")).not.toBeInTheDocument();
  });

  it("the route without ?id= says no record was chosen; with one it shows the session", async () => {
    const View = (await import("@/app/(console)/selling/till-sessions/view/page")).default;
    const { unmount } = renderAs(<View />, FOUNDER);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
    unmount();
    nav.query = `id=${KHAN_SHORT}`;
    renderAs(<View />, FOUNDER);
    expect(await screen.findByText("Reason for the difference: Change given twice")).toBeInTheDocument();
  });
});

describe("close dialog", () => {
  const fill = (values: Partial<Record<"cash" | "card" | "store credit" | "points", string>>) => {
    for (const [m, v] of Object.entries(values)) fireEvent.change(screen.getByLabelText(`Counted ${m}`), { target: { value: v } });
  };
  const btn = () => screen.getByRole("button", { name: "Close and send to head office" });

  it("Close stays disabled until every method has a count", async () => {
    renderAs(<CloseDialog session={await get(BANDRA_OPEN)} onOpenChange={() => {}} />, PRIYA);
    await screen.findByLabelText("Counted cash");
    fill({ cash: "2000", card: "0", "store credit": "0" });
    expect(btn()).toBeDisabled();
    fill({ points: "0" });
    expect(btn()).toBeEnabled();
    expect(screen.queryByLabelText("Reason for the difference")).not.toBeInTheDocument();
  });

  it("a 1-paisa card difference asks for a reason; a whitespace reason is refused; a real one closes", async () => {
    const onOpenChange = vi.fn();
    renderAs(<CloseDialog session={await get(BANDRA_OPEN)} onOpenChange={onOpenChange} />, PRIYA);
    await screen.findByLabelText("Counted cash");
    fill({ cash: "2000", card: "0.01", "store credit": "0", points: "0" });
    expect(within(screen.getByRole("dialog")).getByText("₹0.01")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason for the difference"), { target: { value: "   " } });
    fireEvent.click(btn());
    expect(await screen.findByRole("alert")).toHaveTextContent("give a reason");
    expect((await get(BANDRA_OPEN)).status).toBe("open");
    fireEvent.change(screen.getByLabelText("Reason for the difference"), { target: { value: "Card slip" } });
    fireEvent.click(btn());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(await get(BANDRA_OPEN)).toMatchObject({ status: "closed", differenceReason: "Card slip" });
  });

  it("a negative count is refused with a message and nothing closes", async () => {
    renderAs(<CloseDialog session={await get(BANDRA_OPEN)} onOpenChange={() => {}} />, PRIYA);
    await screen.findByLabelText("Counted cash");
    fill({ cash: "-1", card: "0", "store credit": "0", points: "0" });
    fireEvent.change(screen.getByLabelText("Reason for the difference"), { target: { value: "x" } });
    fireEvent.click(btn());
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the counted cash");
    expect((await get(BANDRA_OPEN)).status).toBe("open");
  });

  it("closing from the till page returns the till to Open the till", async () => {
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("button", { name: "Close the till" }));
    await screen.findByLabelText("Counted cash");
    fill({ cash: "2000", card: "0", "store credit": "0", points: "0" });
    fireEvent.click(btn());
    expect(await screen.findByText("Open the till")).toBeInTheDocument();
    expect((await get(BANDRA_OPEN)).status).toBe("closed");
  });
});
