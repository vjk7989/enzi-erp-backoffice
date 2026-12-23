import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import customsSeed from "@/src/data/seed/stock/customs-movements.json";
import landedCosts from "@/src/data/seed/money/landed-costs.json";
import receipts from "@/src/data/seed/buying/receipts.json";
import { recordHref } from "@/src/shell/links";

import { transferPrice } from "@enzi/domain/finance/intercompany";
import type { Journal } from "@enzi/domain/finance/journal";
import { convertUnits } from "@enzi/domain/finance/money";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Movement } from "@enzi/domain/stock/ledger";

import { ledgerRepo } from "../../stock/ledger/data";
import { bookRepo, journalRepo, periodRepo, postJournals } from "../data";
import { postRevaluation } from "../fx/revaluation";
import { postOpening } from "../opening/data";
import { closeCheck, closePeriod } from "../periods/data";
import { loadPostingData, pendingPostings, postDrafts, postNewEvents, type PostingData } from "../posting";
import { confirmIgst, confirmMarkup, loadIntercompany } from "./data";
import { Intercompany } from "./page";

// S6.19 edge cases. Seams: loadPostingData as seen by the screen (empty state, odd pairs, rates) and confirmSetting (one book refusing).
const h = vi.hoisted(() => ({ tweak: undefined as undefined | ((d: PostingData) => PostingData), failFor: undefined as string | undefined }));
vi.mock("../posting", async (importOriginal) => {
  const real = await importOriginal<typeof import("../posting")>();
  return { ...real, loadPostingData: async () => (h.tweak ? h.tweak(await real.loadPostingData()) : real.loadPostingData()) };
});
vi.mock("@enzi/domain/finance/books", async (importOriginal) => {
  const real = await importOriginal<typeof import("@enzi/domain/finance/books")>();
  return {
    ...real,
    confirmSetting: (...args: Parameters<typeof real.confirmSetting>) =>
      args[0].companyId === h.failFor ? { ok: false as const, error: `Edge refusal for ${h.failFor}.` } : real.confirmSetting(...args),
  };
});

const AT = "2026-12-14T04:30:00.000Z"; // 10:00 on 14 Dec in Kolkata
const LATE_EVENING_UTC = "2026-12-13T20:00:00.000Z"; // 01:30 on 14 Dec in Kolkata, still 13 Dec in UTC
const SG_DEC = "co-sg-2026-09";
const IN_DEC = "co-in-2026-09";
const SG_NOV = "co-sg-2026-08";
const BADGE = "Placeholder – adviser to confirm";
const ADVISER = /adviser has not confirmed/;
const actor = (id: string, name: string, role: string): Ctx => ({ user: { id, name, role }, at: AT }) as Ctx;
const finance = actor("usr-farah", "Farah Khan", "finance");
const founder = actor("usr-sujith", "Sujith", "founder");
const auditor = actor("usr-anil", "Anil", "auditor");
const designer = actor("usr-kabir", "Kabir", "designer");

const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<Intercompany />, { wrapper: AppProviders });
};
const books = async () => (await bookRepo.list({ pageSize: 100 })).items;
const book = async (companyId: string) => (await books()).find((b) => b.companyId === companyId)!;
const markupOf = async (companyId: string) => (await book(companyId)).settings.find((s) => s.key === "transferMarkupPct")!;
const journals = async () => (await journalRepo.list({ pageSize: 10_000 })).items;
const isCustoms = (j: Journal) => j.source !== "manual" && j.source.type.startsWith("customs-transfer");
const customs = async () => (await journals()).filter(isCustoms);
const lineSum = (j: { lines: readonly { account: string; debit: number; credit: number }[] }, code: string, side: "debit" | "credit") =>
  j.lines.filter((l) => l.account === code).reduce((n, l) => n + l[side], 0);
const customsDrafts = async () => pendingPostings(await loadPostingData()).drafts.filter((d) => d.source.type.startsWith("customs-transfer"));
/** Posts only the seeded customs drafts (optionally one book), nothing else. */
const postCustoms = async (companyId?: string) => {
  const drafts = (await customsDrafts()).filter((d) => !companyId || d.companyId === companyId);
  const r = await postDrafts({ drafts, exceptions: [] }, finance);
  expect(r.refusal).toBeUndefined();
  expect(r.posted).toBe(drafts.length);
};
const mustOk = async (p: Promise<{ ok: true } | { ok: false; error: string }>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error);
};
/** Placeholder journals in the period that are not customs transfers (the old rule applies to them). */
/** E9.4: closing needs the book's opening journal; post a balanced one so only the rule under test speaks. */
const openBook = async (companyId: string) => {
  const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
  if (!r.ok) throw new Error(r.error);
};
const otherPlaceholders = async (companyId: string, month: string) =>
  (await journals()).filter((j) => j.placeholder && j.companyId === companyId && j.date.startsWith(month) && !isCustoms(j)).length;
const mv = (id: string, ownerId: string, qty: number, over: Partial<Movement> = {}): Movement =>
  ({
    id, at: "2026-12-09T06:00:00.000Z", skuId: "mat-twl-sage", locationId: "loc-lanka", state: "ready", ownerId, qty, kind: "owner-change",
    refType: "customs", refId: "cus-edge-9", by: "Edge", createdAt: AT, updatedAt: AT, ...over,
  }) as Movement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
  h.tweak = undefined;
  h.failFor = undefined;
});
afterEach(() => vi.useRealTimers());

describe("AC4 customs seed", () => {
  const [receipt, out, into] = customsSeed;
  const lc = landedCosts.find((l) => l.number === "LC-000001")!;
  const grn = receipts.find((r) => r.id === lc.receiptId)!;

  it("is one co-sg → co-in owner change of 400 m mat-twl-sage on 8 Dec under cus-000001, after LC-000001 was posted", () => {
    expect(customsSeed).toHaveLength(3);
    expect([out!.kind, into!.kind, out!.refId, into!.refId, out!.ownerId, into!.ownerId]).toEqual(["owner-change", "owner-change", "cus-000001", "cus-000001", "co-sg", "co-in"]);
    expect([out!.qty, into!.qty, out!.skuId, into!.skuId, out!.at]).toEqual([-400, 400, "mat-twl-sage", "mat-twl-sage", into!.at]);
    expect(new Date(out!.at).toLocaleDateString("en-CA")).toBe("2026-12-08"); // Kolkata local day
    const posted = lc.history.find((x) => /posted/.test(x.text))!.at;
    expect(out!.at > posted).toBe(true);
  });

  it("the supporting receipt row matches GRN-000014 (the receipt behind LC-000001): same SKU, place, qty, SG owner, on or before the change", () => {
    const line = grn.lines.find((l) => l.materialId === "mat-twl-sage")!;
    expect(receipt).toMatchObject({ kind: "receipt", refType: "receipt", refId: grn.id, skuId: line.materialId, locationId: grn.locationId, ownerId: "co-sg", qty: line.qty });
    expect(receipt!.at <= out!.at).toBe(true);
    expect(-out!.qty).toBeLessThanOrEqual(receipt!.qty);
  });

  it("no other ledger seed row repeats the GRN-000014 receipt (no double stock)", async () => {
    const rows = (await ledgerRepo.list({ pageSize: 1_000_000 })).items.filter((m) => m.refId === grn.id);
    expect(rows.map((m) => m.id)).toEqual(["mv-cu-0001"]);
  });
});

describe("AC1 transfer list", () => {
  it("before posting: one row with date, name, qty and SG cost/price from the draft; price is exactly the domain transfer price (minor units)", async () => {
    const ic = await loadIntercompany();
    expect(ic.transfers).toHaveLength(1);
    const t = ic.transfers[0]!;
    expect(t).toMatchObject({ refId: "cus-000001", skuId: "mat-twl-sage", date: "2026-12-08", qty: 400, sgJournal: undefined, inJournal: undefined });
    expect(t.name).not.toBe("mat-twl-sage"); // the material's name, not its id
    expect(Number.isInteger(t.cost) && t.cost! > 0).toBe(true);
    expect(t.price).toBe(transferPrice(t.cost!, await book("co-sg")));
    expect(t.price).toBe(convertUnits(t.cost!, 1.1));
    expect(ic).toMatchObject({ placeholder: true, markup: 10 });
  });

  it("a fractional markup rounds the price to whole cents like the domain; IN amount is that price at the 8 Dec SGD→INR rate (62)", async () => {
    await mustOk(confirmMarkup(12.345, "Sathguru", "2026-12-14", finance));
    await postCustoms();
    const [t] = (await loadIntercompany()).transfers;
    expect(Number.isInteger(t!.price)).toBe(true);
    expect(t!.price).toBe(transferPrice(t!.cost!, await book("co-sg")));
    const inJ = (await customs()).find((j) => j.companyId === "co-in")!;
    expect(lineSum(inJ, "1300", "debit")).toBe(convertUnits(t!.price!, 62));
    expect(lineSum(inJ, "2500", "credit")).toBe(convertUnits(t!.price!, 62));
  });

  it("markup 0 (lower bound) gives price = cost", async () => {
    await mustOk(confirmMarkup(0, "Sathguru", "2026-12-14", finance));
    await postCustoms();
    const [t] = (await loadIntercompany()).transfers;
    expect(t!.price).toBe(t!.cost);
  });

  it("only the SG side posted: SG link + 'Not posted yet' for IN; SG 1250 = price, IN 2500 = 0, difference ≠ 0", async () => {
    await postCustoms("co-sg");
    const ic = await loadIntercompany();
    const t = ic.transfers[0]!;
    expect(t.sgJournal).toBeTruthy();
    expect(t.inJournal).toBeUndefined();
    expect(ic.balances).toEqual([
      { companyId: "co-sg", account: "1250", counterpart: "co-in", currency: "SGD", amount: t.price },
      { companyId: "co-in", account: "2500", counterpart: "co-sg", currency: "INR", amount: 0 },
    ]);
    expect(ic.difference).toBe(-convertUnits(t.price!, 62));
    expect(ic.difference).not.toBe(0);
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Customs transfers" });
    await waitFor(() => expect(within(table).getAllByRole("link")).toHaveLength(1));
    expect(within(table).getByRole("link", { name: t.sgJournal })).toHaveAttribute("href", recordHref("journals", t.sgJournal!));
    expect(within(table).getAllByText("Not posted yet")).toHaveLength(1);
  });

  it("both sides posted: links point at each journal's record page; difference is 0 at the booking rate", async () => {
    await postCustoms();
    const ic = await loadIntercompany();
    const t = ic.transfers[0]!;
    const byBook = Object.fromEntries((await customs()).map((j) => [j.companyId, j.number]));
    expect([t.sgJournal, t.inJournal]).toEqual([byBook["co-sg"], byBook["co-in"]]);
    expect(ic.balances.map((b) => b.amount)).toEqual([t.price, convertUnits(t.price!, 62)]);
    expect(ic.difference).toBe(0);
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Customs transfers" });
    await waitFor(() => expect(within(table).getAllByRole("link")).toHaveLength(2));
    for (const n of [t.sgJournal!, t.inJournal!]) expect(within(table).getByRole("link", { name: n })).toHaveAttribute("href", recordHref("journals", n));
    expect(screen.getByText("INR 0.00")).toBeInTheDocument();
  });

  it("a later SGD→INR rate shows the FX difference; with no SGD→INR rate the screen says so", async () => {
    await postCustoms();
    const later = { id: "fx-edge", date: "2026-12-10", from: "SGD", to: "INR", rate: 63 };
    h.tweak = (d) => ({ ...d, rates: [...d.rates, later] });
    const ic = await loadIntercompany();
    const price = ic.transfers[0]!.price!;
    expect(ic.difference).toBe(convertUnits(price, 62) - convertUnits(price, 63));
    expect(ic.difference).toBeLessThan(0);
    h.tweak = (d) => ({ ...d, rates: d.rates.filter((r) => !(r.from === "SGD" && r.to === "INR") && !(r.from === "INR" && r.to === "SGD")) });
    expect((await loadIntercompany()).difference).toBeUndefined();
    as("usr-farah");
    expect(await screen.findByText("No SGD to INR rate")).toBeInTheDocument();
  });

  it("balances count 1250/2500 from every posted journal (supplier invoices too), net of reversals' sides", async () => {
    await postNewEvents(finance);
    const all = await journals();
    const net = (companyId: string, code: string, side: "debit" | "credit") =>
      all.filter((j) => j.companyId === companyId).reduce((n, j) => n + lineSum(j, code, side) - lineSum(j, code, side === "debit" ? "credit" : "debit"), 0);
    const ic = await loadIntercompany();
    expect(ic.balances.map((b) => b.amount)).toEqual([net("co-sg", "1250", "debit"), net("co-in", "2500", "credit")]);
    expect(ic.difference).toBe(ic.balances[1]!.amount - convertUnits(ic.balances[0]!.amount, 62));
  });

  it("empty state: no owner changes gives 'No customs transfers yet.' and zero balances", async () => {
    h.tweak = (d) => ({ ...d, movements: d.movements.filter((m) => m.kind !== "owner-change") });
    as("usr-farah");
    expect(await screen.findByText("No customs transfers yet.")).toBeInTheDocument();
    expect((await loadIntercompany()).balances.map((b) => b.amount)).toEqual([0, 0]);
  });

  it("pairs only matching out/in rows: a qty mismatch, an in→sg reverse change and an unpaired out are not listed", async () => {
    h.tweak = (d) => ({
      ...d,
      movements: [
        ...d.movements,
        mv("mv-e-1", "co-sg", -5), mv("mv-e-2", "co-in", 4), // qty differs
        mv("mv-e-3", "co-in", -3, { refId: "cus-edge-10" }), mv("mv-e-4", "co-sg", 3, { refId: "cus-edge-10" }), // reverse direction
        mv("mv-e-5", "co-sg", -2, { refId: "cus-edge-11" }), // no in row
      ],
    });
    expect((await loadIntercompany()).transfers.map((t) => t.refId)).toEqual(["cus-000001"]);
  });

  it("two transfers list newest first", async () => {
    h.tweak = (d) => ({ ...d, movements: [...d.movements, mv("mv-e-6", "co-sg", -5, { at: "2026-12-01T06:00:00.000Z" }), mv("mv-e-7", "co-in", 5, { at: "2026-12-01T06:00:00.000Z" })] });
    expect((await loadIntercompany()).transfers.map((t) => [t.refId, t.date])).toEqual([["cus-000001", "2026-12-08"], ["cus-edge-9", "2026-12-01"]]);
  });

  it("the Date column shows the Kolkata day of the change", async () => {
    as("usr-farah");
    const table = await screen.findByRole("table", { name: "Customs transfers" });
    expect(within(table).getByText("8 Dec")).toBeInTheDocument();
  });
});

describe("AC2 roles on the screen", () => {
  it.each([
    ["usr-farah", true],
    ["usr-sujith", true],
    ["usr-anil", false],
    ["usr-kabir", false],
  ])("%s sees the badge; Confirm with adviser shown = %s", async (userId, shown) => {
    as(userId);
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.getByText(BADGE)).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Confirm with adviser" })).toHaveLength(shown ? 1 : 0);
  });

  it("once confirmed, neither badge nor button shows, even for finance", async () => {
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    as("usr-farah");
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.queryByText(BADGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm with adviser" })).not.toBeInTheDocument();
  });
});

describe("AC2 confirmMarkup: values, note, date, roles, all or nothing", () => {
  const unchanged = async () => {
    for (const id of ["co-sg", "co-in"]) expect(await markupOf(id)).toMatchObject({ value: 10, status: "placeholder" });
  };

  it.each([0, 100, 7.5])("accepts %s and records value, note, date and who in both books", async (value) => {
    expect(await confirmMarkup(value, "  Sathguru  ", "2026-12-14", founder)).toEqual({ ok: true });
    for (const id of ["co-sg", "co-in"])
      expect(await markupOf(id)).toEqual({ key: "transferMarkupPct", value, status: "confirmed", confirmedBy: "Sujith", confirmedOn: "2026-12-14", note: "Sathguru" });
  });

  it.each([-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY])("refuses markup %s and changes neither book", async (value) => {
    expect(await confirmMarkup(value, "Sathguru", "2026-12-14", finance)).toEqual({ ok: false, error: "The transfer markup is a number from 0 to 100." });
    await unchanged();
  });

  it.each(["", "   ", "\n\t"])("refuses note %j", async (note) => {
    expect(await confirmMarkup(10, note, "2026-12-14", finance)).toEqual({ ok: false, error: "Say what the adviser confirmed." });
    await unchanged();
  });

  it.each(["2026-02-30", "2026-13-01", "14/12/2026", "", "2026-12-1"])("refuses date %j", async (on) => {
    expect(await confirmMarkup(10, "Sathguru", on, finance)).toEqual({ ok: false, error: "Give the confirmation date as YYYY-MM-DD." });
    await unchanged();
  });

  it.each([auditor, designer])("refuses $user.role and writes nothing", async (ctx) => {
    const update = vi.spyOn(bookRepo, "update");
    try {
      expect(await confirmMarkup(10, "Sathguru", "2026-12-14", ctx)).toEqual({ ok: false, error: "Only finance or the founder can confirm a setting." });
      expect(update).not.toHaveBeenCalled();
    } finally {
      update.mockRestore();
    }
    await unchanged();
  });

  it.each(["co-sg", "co-in"])("one book refusing (%s) changes neither book and writes nothing", async (companyId) => {
    h.failFor = companyId;
    const update = vi.spyOn(bookRepo, "update");
    try {
      expect(await confirmMarkup(10, "Sathguru", "2026-12-14", finance)).toEqual({ ok: false, error: `Edge refusal for ${companyId}.` });
      expect(update).not.toHaveBeenCalled();
    } finally {
      update.mockRestore();
    }
    await unchanged();
  });

  it("touches only transferMarkupPct: the IGST setting stays a placeholder in both books; the draft co-x book is untouched", async () => {
    const coX = await book("co-x");
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    for (const id of ["co-sg", "co-in"]) expect((await book(id)).settings.find((s) => s.key === "importIgstRecoverable")).toMatchObject({ status: "placeholder" });
    expect((await book("co-x")).settings).toEqual(coX.settings);
  });

  it("two confirms at once run one after the other; both books end with the second value", async () => {
    const results = await Promise.all([confirmMarkup(8, "First", "2026-12-14", finance), confirmMarkup(9, "Second", "2026-12-14", founder)]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    for (const id of ["co-sg", "co-in"]) expect(await markupOf(id)).toMatchObject({ value: 9, note: "Second", confirmedBy: "Sujith" });
  });
});

describe("AC2 confirm dialog", () => {
  const open = async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm with adviser" }));
    return screen.findByRole("dialog");
  };

  it("prefills the current markup and today's Kolkata date (01:30 IST is already the 14th)", async () => {
    vi.setSystemTime(new Date(LATE_EVENING_UTC));
    await open();
    expect(screen.getByLabelText("Markup %")).toHaveValue("10");
    expect(screen.getByLabelText("Confirmed on")).toHaveValue("2026-12-14");
    expect(screen.getByLabelText("Note (who confirmed)")).toHaveValue("");
  });

  it.each([
    ["abc", "Sathguru", "2026-12-14", "The transfer markup is a number from 0 to 100."],
    ["", "Sathguru", "2026-12-14", "The transfer markup is a number from 0 to 100."],
    ["-1", "Sathguru", "2026-12-14", "The transfer markup is a number from 0 to 100."],
    ["101", "Sathguru", "2026-12-14", "The transfer markup is a number from 0 to 100."],
    ["10", "   ", "2026-12-14", "Say what the adviser confirmed."],
    ["10", "Sathguru", "2026-02-30", "Give the confirmation date as YYYY-MM-DD."],
  ])("value %j note %j date %j shows the refusal and writes nothing", async (value, note, on, error) => {
    await open();
    fireEvent.change(screen.getByLabelText("Markup %"), { target: { value } });
    fireEvent.change(screen.getByLabelText("Note (who confirmed)"), { target: { value: note } });
    fireEvent.change(screen.getByLabelText("Confirmed on"), { target: { value: on } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    for (const id of ["co-sg", "co-in"]) expect(await markupOf(id)).toMatchObject({ status: "placeholder", value: 10 });
  });

  it("a double click on Confirm writes once (one update per book) and the dialog closes", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Markup %"), { target: { value: " 12.5 " } });
    fireEvent.change(screen.getByLabelText("Note (who confirmed)"), { target: { value: "Sathguru" } });
    const update = vi.spyOn(bookRepo, "update");
    try {
      const btn = screen.getByRole("button", { name: "Confirm" });
      fireEvent.click(btn);
      fireEvent.click(btn);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(update).toHaveBeenCalledTimes(2);
    } finally {
      update.mockRestore();
    }
    for (const id of ["co-sg", "co-in"]) expect(await markupOf(id)).toMatchObject({ status: "confirmed", value: 12.5, confirmedOn: "2026-12-14", confirmedBy: "Farah Khan" });
    await waitFor(() => expect(screen.queryByText(BADGE)).not.toBeInTheDocument());
  });

  it("Cancel writes nothing and keeps the badge", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Note (who confirmed)"), { target: { value: "Sathguru" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(BADGE)).toBeInTheDocument();
    expect(await markupOf("co-sg")).toMatchObject({ status: "placeholder" });
  });
});

describe("AC2/AC3 posting and the period close blocker", () => {
  it("before confirming, posting the seed flags both IC journals and December in both books names the adviser blocker", async () => {
    await postNewEvents(finance);
    const ic = await customs();
    expect(ic.map((j) => [j.companyId, j.date, j.placeholder])).toEqual(expect.arrayContaining([["co-sg", "2026-12-08", true], ["co-in", "2026-12-08", true]]));
    expect(ic).toHaveLength(2);
    expect((await closeCheck(SG_DEC)).blockers.join(" ")).toMatch(ADVISER);
    expect((await closeCheck(IN_DEC)).blockers.join(" ")).toMatch(ADVISER);
  });

  it("before confirming, closing December in January names both November and the adviser", async () => {
    await openBook("co-sg");
    await postNewEvents(finance);
    vi.setSystemTime(new Date("2027-01-05T04:30:00.000Z"));
    const n = (await customs()).filter((j) => j.companyId === "co-sg").length + (await otherPlaceholders("co-sg", "2026-12"));
    const r = await closePeriod(SG_DEC, finance);
    expect(r).toEqual({ ok: false, error: `Close ${SG_NOV} first; it is still open. ${n} journal${n === 1 ? "" : "s"} use${n === 1 ? "s" : ""} a setting the adviser has not confirmed. The foreign payables are not revalued yet.` });
  });

  it("after confirming and running the posting on the seed: IC journals carry no flag and December is blocked only by the order rule", async () => {
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    await openBook("co-sg");
    await postNewEvents(finance);
    const ic = await customs();
    expect(ic).toHaveLength(2);
    expect(ic.some((j) => j.placeholder)).toBe(false);
    expect(await otherPlaceholders("co-sg", "2026-12")).toBe(0);
    vi.setSystemTime(new Date("2027-01-05T04:30:00.000Z"));
    expect(await closePeriod(SG_DEC, finance)).toEqual({ ok: false, error: `Close ${SG_NOV} first; it is still open. The foreign payables are not revalued yet.` });
    await mustOk(postRevaluation(SG_DEC, finance)); // E24 R8: a Singapore month with foreign payables is revalued before it closes
    expect(await closePeriod(SG_DEC, finance)).toEqual({ ok: false, error: `Close ${SG_NOV} first; it is still open.` });
    await mustOk(closePeriod(SG_NOV, finance));
    await mustOk(closePeriod(SG_DEC, finance));
    expect((await periodRepo.list({ pageSize: 1000 })).items.find((p) => p.id === SG_DEC)!.status).toBe("closed");
  });

  it("journals flagged before the confirmation stay flagged but stop blocking; in the IN book other placeholder journals keep counting", async () => {
    await postNewEvents(finance);
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    expect((await customs()).every((j) => j.placeholder)).toBe(true);
    expect((await closeCheck(SG_DEC)).blockers.join(" ")).not.toMatch(ADVISER);
    const others = await otherPlaceholders("co-in", "2026-12");
    const inBlockers = (await closeCheck(IN_DEC)).blockers.join(" ");
    if (others === 0) expect(inBlockers).not.toMatch(ADVISER);
    else expect(inBlockers).toMatch(new RegExp(`${others} journals? uses? a setting the adviser has not confirmed`));
  });

  it("other placeholder journals keep the old rule: after the markup is confirmed, a manual placeholder journal still blocks while IGST is a placeholder", async () => {
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    const manual = await postJournals(
      [{ companyId: "co-sg", date: "2026-12-02", source: "manual", memo: "Edge", placeholder: true, by: "usr-farah", at: AT, lines: [{ account: "1100", debit: 100, credit: 0 }, { account: "3000", debit: 0, credit: 100 }] }],
      finance,
    );
    expect(manual.ok).toBe(true);
    expect((await closeCheck(SG_DEC)).blockers.join(" ")).toMatch(/1 journal uses a setting the adviser has not confirmed/);
    const sg = await book("co-sg");
    await bookRepo.update(sg.id, { settings: sg.settings.map((s) => ({ ...s, status: "confirmed" as const })) });
    expect((await closeCheck(SG_DEC)).blockers.join(" ")).not.toMatch(ADVISER);
  });

  it("customs journals follow the SG markup only: confirming every IN setting by hand does not clear the IN customs journal's blocker", async () => {
    await postCustoms();
    const inn = await book("co-in");
    await bookRepo.update(inn.id, { settings: inn.settings.map((s) => ({ ...s, status: "confirmed" as const })) });
    expect((await closeCheck(IN_DEC)).blockers.join(" ")).toMatch(/1 journal uses a setting the adviser has not confirmed/);
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    expect((await closeCheck(IN_DEC)).blockers.join(" ")).not.toMatch(ADVISER);
  });

  it("a confirmation does not touch November: the December customs journals never block November", async () => {
    await postNewEvents(finance);
    expect((await closeCheck(SG_NOV)).blockers.join(" ")).not.toMatch(ADVISER);
  });
});

// S6.24 round 2 edges (AC d): "Confirm import IGST" per book, and the period close rule that follows it.
describe("S6.24 confirmIgst: yes/no per book, all or nothing, note, date, roles", () => {
  const igstOf = async (companyId: string) => (await book(companyId)).settings.find((s) => s.key === "importIgstRecoverable")!;
  const unchanged = async () => {
    for (const id of ["co-sg", "co-in"]) expect(await igstOf(id)).toMatchObject({ value: true, status: "placeholder" });
  };

  it.each([
    [true, false],
    [false, true],
    [false, false],
  ])("records Singapore %s and India %s separately, with note, date and who", async (sg, inn) => {
    expect(await confirmIgst({ "co-sg": sg, "co-in": inn }, "  Sathguru  ", "2026-12-14", founder)).toEqual({ ok: true });
    expect(await igstOf("co-sg")).toEqual({ key: "importIgstRecoverable", value: sg, status: "confirmed", confirmedBy: "Sujith", confirmedOn: "2026-12-14", note: "Sathguru" });
    expect(await igstOf("co-in")).toMatchObject({ value: inn, status: "confirmed" });
  });

  it("today is accepted; tomorrow is refused and nothing changes", async () => {
    expect(await confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-15", finance)).toEqual({ ok: false, error: "The confirmation date cannot be in the future." });
    await unchanged();
    expect(await confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance)).toEqual({ ok: true });
  });

  it.each(["", "   ", "\n\t"])("refuses note %j and writes nothing", async (note) => {
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, note, "2026-12-14", finance)).toEqual({ ok: false, error: "Say what the adviser confirmed." });
    await unchanged();
  });

  it.each(["2026-02-30", "14/12/2026", ""])("refuses date %j", async (on) => {
    expect(await confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", on, finance)).toEqual({ ok: false, error: "Give the confirmation date as YYYY-MM-DD." });
    await unchanged();
  });

  it("a value that is not yes or no for one book refuses both", async () => {
    expect(await confirmIgst({ "co-sg": true, "co-in": "yes" } as never, "Sathguru", "2026-12-14", finance)).toEqual({ ok: false, error: "Import IGST recoverable is yes or no." });
    await unchanged();
  });

  it.each([auditor, designer])("refuses $user.role and writes nothing", async (ctx) => {
    const update = vi.spyOn(bookRepo, "update");
    try {
      expect(await confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", ctx)).toEqual({ ok: false, error: "Only finance or the founder can confirm a setting." });
      expect(update).not.toHaveBeenCalled();
    } finally {
      update.mockRestore();
    }
    await unchanged();
  });

  it.each(["co-sg", "co-in"])("one book refusing (%s) changes neither book", async (companyId) => {
    h.failFor = companyId;
    const update = vi.spyOn(bookRepo, "update");
    try {
      expect(await confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", "2026-12-14", finance)).toEqual({ ok: false, error: `Edge refusal for ${companyId}.` });
      expect(update).not.toHaveBeenCalled();
    } finally {
      update.mockRestore();
    }
    await unchanged();
  });

  it("touches only importIgstRecoverable: the markup stays a placeholder; the co-x book is untouched", async () => {
    const coX = await book("co-x");
    await mustOk(confirmIgst({ "co-sg": true, "co-in": false }, "Sathguru", "2026-12-14", finance));
    for (const id of ["co-sg", "co-in"]) expect(await markupOf(id)).toMatchObject({ status: "placeholder" });
    expect((await book("co-x")).settings).toEqual(coX.settings);
  });
});

describe("S6.24 Confirm import IGST on the screen", () => {
  it.each([
    ["usr-farah", 1],
    ["usr-sujith", 1],
    ["usr-anil", 0],
    ["usr-kabir", 0],
  ])("%s sees %i Confirm import IGST button(s)", async (userId, n) => {
    as(userId);
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.queryAllByRole("button", { name: "Confirm import IGST" })).toHaveLength(n);
  });

  it("the two buttons are independent: confirming the markup keeps IGST's, confirming IGST keeps the markup's", async () => {
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    let view = as("usr-farah");
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.getByRole("button", { name: "Confirm import IGST" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm with adviser" })).toBeNull();
    view.unmount();
    localStorage.clear();
    await mustOk(confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance));
    view = as("usr-farah");
    await screen.findByRole("table", { name: "Customs transfers" });
    expect(screen.queryByRole("button", { name: "Confirm import IGST" })).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm with adviser" })).toBeInTheDocument();
  });

  it("the dialog prefills each book's current answer, refuses a blank note and a future date, then confirms and the button goes", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm import IGST" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Singapore book: recoverable" })).toHaveTextContent("Yes");
    expect(within(dialog).getByRole("combobox", { name: "India book: recoverable" })).toHaveTextContent("Yes");
    expect(within(dialog).getByLabelText("Confirmed on")).toHaveValue("2026-12-14");
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Say what the adviser confirmed.");
    fireEvent.change(within(dialog).getByLabelText("Note (who confirmed)"), { target: { value: "Sathguru" } });
    fireEvent.change(within(dialog).getByLabelText("Confirmed on"), { target: { value: "2026-12-15" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("The confirmation date cannot be in the future."));
    expect((await book("co-in")).settings.find((s) => s.key === "importIgstRecoverable")?.status).toBe("placeholder");
    fireEvent.change(within(dialog).getByLabelText("Confirmed on"), { target: { value: "2026-12-14" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Confirm import IGST" })).toBeNull());
    for (const id of ["co-sg", "co-in"]) expect((await book(id)).settings.find((s) => s.key === "importIgstRecoverable")).toMatchObject({ status: "confirmed", value: true, note: "Sathguru" });
  });
});

describe("S6.24 period close: non-customs placeholders follow the book's IGST, customs follow the markup", () => {
  const placeholderManual = (companyId: string) =>
    postJournals(
      [{ companyId, date: "2026-12-02", source: "manual", memo: "Edge IGST", placeholder: true, by: "usr-farah", at: AT, lines: [{ account: "1100", debit: 100, credit: 0 }, { account: "3000", debit: 0, credit: 100 }] }],
      finance,
    );
  const blockers = async (id: string) => (await closeCheck(id)).blockers.join(" ");

  it("IN December with a customs journal and an IGST placeholder: 2 → IGST confirmed → 1 (customs) → markup confirmed → none", async () => {
    await postCustoms("co-in");
    expect((await placeholderManual("co-in")).ok).toBe(true);
    expect(await blockers(IN_DEC)).toMatch(/2 journals use a setting the adviser has not confirmed/);
    await mustOk(confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance));
    expect(await blockers(IN_DEC)).toMatch(/1 journal uses a setting the adviser has not confirmed/);
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    expect(await blockers(IN_DEC)).not.toMatch(ADVISER);
  });

  it("the other order: markup first leaves the IGST placeholder blocking until IGST is confirmed", async () => {
    await postCustoms("co-in");
    expect((await placeholderManual("co-in")).ok).toBe(true);
    await mustOk(confirmMarkup(10, "Sathguru", "2026-12-14", finance));
    expect(await blockers(IN_DEC)).toMatch(/1 journal uses a setting the adviser has not confirmed/);
    await mustOk(confirmIgst({ "co-sg": false, "co-in": false }, "Sathguru", "2026-12-14", finance));
    expect(await blockers(IN_DEC)).not.toMatch(ADVISER);
  });

  it("answering No still counts as confirmed", async () => {
    expect((await placeholderManual("co-sg")).ok).toBe(true);
    expect(await blockers(SG_DEC)).toMatch(ADVISER);
    await mustOk(confirmIgst({ "co-sg": false, "co-in": true }, "Sathguru", "2026-12-14", finance));
    expect(await blockers(SG_DEC)).not.toMatch(ADVISER);
  });

  it("each period reads its own book: only Singapore's IGST confirmed clears Singapore, India still blocks", async () => {
    expect((await placeholderManual("co-sg")).ok).toBe(true);
    expect((await placeholderManual("co-in")).ok).toBe(true);
    const sg = await book("co-sg");
    await bookRepo.update(sg.id, { settings: sg.settings.map((s) => (s.key === "importIgstRecoverable" ? { ...s, status: "confirmed" as const } : s)) });
    expect(await blockers(SG_DEC)).not.toMatch(ADVISER);
    expect(await blockers(IN_DEC)).toMatch(/1 journal uses a setting the adviser has not confirmed/);
  });

  it("an IGST confirmation alone does not clear a customs journal in Singapore", async () => {
    await postCustoms("co-sg");
    await mustOk(confirmIgst({ "co-sg": true, "co-in": true }, "Sathguru", "2026-12-14", finance));
    expect(await blockers(SG_DEC)).toMatch(/1 journal uses a setting the adviser has not confirmed/);
  });
});
