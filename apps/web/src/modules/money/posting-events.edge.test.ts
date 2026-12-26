// E38.15 edges (spec section E38.15, ADR-248). Two faults matter: an event in the books offered again, and an event never offered.
// Average cost Rs 800 a piece unless a test says otherwise, one point = Rs 1. Amounts are paise, worked out by hand. Tests run in India time.
import type { Journal, NewJournal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import { postingRefusal } from "@enzi/domain/finance/periods";
import { postCreditIssueWithoutNote, postPoints } from "@enzi/domain/finance/post-selling";
import { postCogs } from "@enzi/domain/finance/post-stock";
import { tagStore } from "@enzi/domain/finance/statements";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { reverseJournal } from "@enzi/domain/finance/journal";
import type { Movement } from "@enzi/domain/stock/ledger";

import { creditRepo, pointsRepo } from "../selling/customers/data";
import { ledgerRepo } from "../stock/ledger/data";
import { storeIdsOf } from "./chart/data";
import { journalRepo, periodRepo } from "./data";
import { costEvents, goneCosts } from "./landed-costs/data";
import { closeCheck } from "./periods/data";
import { goLiveOf, loadPostingData, pendingPostings, postDrafts, postNewEvents, type PostingData } from "./posting";

const SKU = "sku-pace-tee-ember-s";
const COST = 80_000;
const TYPES = ["cogs", "credit-issue", "points"];
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };

const row = (id: string, at: string, pieces: number, over: Partial<Movement> = {}) =>
  ({ id, at, createdAt: at, updatedAt: at, by: "u", skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: -pieces, kind: "sale", refType: "sales-order", refId: "so-1", ...over }) as Movement;
const credit = (id: string, at: string, amount: number, ref = "WEB-1") => ({ id, at, createdAt: `${at}T06:00:00.000Z`, customerId: "cus-001", kind: "issue" as const, amount, ref });
const point = (id: string, at: string, points: number, kind: "earn" | "reverse" = "reverse", ref = "WEB-1") => ({ id, at, createdAt: `${at}T06:00:00.000Z`, customerId: "cus-001", kind, points, ref });

const buy = (id: string, on: string, qty: number, rate: number, companyId = "co-in", currency = "INR") => ({
  po: { id: `po-${id}`, number: `PO-${id}`, companyId, currency, lines: [{ id: `l-${id}`, materialId: "mat-gar-pace-tee", qty, uom: "pcs", rate, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder,
  receipt: { id: `rcp-${id}`, number: `GRN-${id}`, status: "posted", poId: `po-${id}`, receivedOn: on, lines: [{ poLineId: `l-${id}`, materialId: "mat-gar-pace-tee", uom: "pcs", qty, qc: "passed", sizes: [{ size: "S", qty }] }] } as unknown as Receipt,
  stock: row(`mv-${id}`, `${on}T06:00:00.000Z`, -qty, { kind: "receipt", refType: undefined, refId: undefined, ownerId: companyId }),
});

let seed: PostingData;
beforeAll(async () => {
  localStorage.clear();
  seed = await loadPostingData();
});
beforeEach(() => localStorage.clear());

/** The seed's books, periods, styles and places with no business events, 100 pieces at Rs 800, and what the test adds. */
function world(over: Partial<PostingData> = {}, buys = [buy("s", "2026-11-30", 100, 800)]): PostingData {
  return {
    ...seed, journals: [], pos: buys.map((b) => b.po), receipts: buys.map((b) => b.receipt), landedCosts: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], ...over, movements: [...buys.map((b) => b.stock), ...(over.movements ?? [])],
  };
}

const mine = (d: PostingData) => pendingPostings(d).drafts.filter((x) => TYPES.includes(x.source.type));
const refused = (d: PostingData) => pendingPostings(d).exceptions.filter((x) => TYPES.includes(x.sourceType));
type Made = Pick<Journal, "date" | "lines">;
/** [date, amount, debit account, credit account], sorted. */
const shape = (js: readonly Made[]) => js.map((x) => [x.date, x.lines[0]!.debit, x.lines[0]!.account, x.lines[1]!.account].join(" ")).sort();
const cogs = (date: string, pieces: number) => `${date} ${pieces * COST} 5000 1300`;
const issued = (date: string, amount: number) => `${date} ${amount * 100} 2300 2400`;
const takenBack = (date: string, points: number) => `${date} ${points * 100} 2410 6000`;

let no = 0;
const store = (drafts: readonly (NewJournal | ReturnType<typeof mine>[number])[], at: string) => drafts.map((d) => ({ ...d, number: `JE-${++no}`, periodId: "p", by: "u", at }) as Journal);
/** What the code after E38.15 posts at `at`. */
const post = (d: PostingData, at: string): PostingData => ({ ...d, journals: [...d.journals, ...store(mine(d), at)] });

/** What the code before E38.15 posted for the three types (`git show main:apps/web/src/modules/money/posting.ts`): one key per order, the whole sale group or nothing, the first entry that is not refused. */
function oldJournals(d: PostingData, at: string): Journal[] {
  const keys = new Set(d.journals.flatMap((j) => (j.source === "manual" ? [] : [j.source.key])));
  const { events } = costEvents({ ...d, landedCosts: d.landedCosts ?? [] });
  const found: NewJournal[] = [];
  const offer = (draft: NewJournal | undefined) => {
    if (!draft || draft.source === "manual" || keys.has(draft.source.key)) return;
    const start = goLiveOf(d.periods, draft.companyId, d.journals);
    if ((start !== undefined && draft.date < start) || postingRefusal([...d.periods], draft.companyId, draft.date)) return;
    keys.add(draft.source.key);
    found.push(draft);
  };
  const noted = new Set(d.returns.filter((r) => r.creditNoteId).map((r) => r.id));
  for (const e of d.creditEntries.filter((x) => x.kind === "issue" && !noted.has(x.ref))) {
    const p = postCreditIssueWithoutNote(e);
    offer("draft" in p ? p.draft : undefined);
  }
  for (const e of d.pointEntries) {
    const p = postPoints(e);
    offer(p && "draft" in p ? p.draft : undefined);
  }
  const groups = new Map<string, Movement[]>();
  for (const m of d.movements) if (m.kind === "sale" && m.refId !== undefined && m.refType !== undefined) groups.set(`${m.ownerId}|${m.refId}`, [...(groups.get(`${m.ownerId}|${m.refId}`) ?? []), m]);
  for (const rows of groups.values()) {
    const p = postCogs(rows, events, d.styles);
    if ("refusal" in p) continue;
    const place = new Set(rows.map((m) => m.locationId)).size === 1 && rows.every((m) => m.refType === "pos-sale") ? rows[0]!.locationId : undefined;
    for (const draft of p.drafts) offer(place && storeIdsOf(d.locations!).includes(place) ? tagStore(draft, place, d.chart) : draft);
  }
  return store(found, at);
}
const oldPost = (d: PostingData, at: string): PostingData => ({ ...d, journals: [...d.journals, ...oldJournals(d, at)] });
const withMonth = (d: PostingData, start: string, status: "open" | "closed"): PostingData => ({ ...d, periods: d.periods.map((p) => (p.start === start && p.companyId === "co-in" ? { ...p, status } : p)) });

describe("every history of three events ends with each event in the books once", () => {
  type Step = "none" | "old" | "new";
  const STEPS: Step[] = ["none", "old", "new"];
  // the new code is never followed by the old one
  const runs = STEPS.flatMap((a) => STEPS.flatMap((b) => STEPS.map((c) => [a, b, c]))).filter((s) => !s.some((x, i) => x === "old" && s.slice(0, i).includes("new")));
  const plans: [string, string[]][] = [
    ["on one day", ["2026-12-05", "2026-12-05", "2026-12-05"]],
    ["on two days", ["2026-12-05", "2026-12-06", "2026-12-06"]],
    ["with the second back-dated", ["2026-12-08", "2026-12-05", "2026-12-08"]],
    ["over a month end", ["2026-12-05", "2027-01-02", "2027-01-02"]],
  ];
  const sizes = [[1, 1, 1], [1, 2, 4]];

  // each event is a shipment, a cancel and a return at once; the three types never meet in one key
  it.each(plans)("%s", (_name, days) => {
    let histories = 0;
    for (const run of runs) for (const size of sizes) for (const shut of [false, true]) for (const gap of [0, 1]) {
      const what = JSON.stringify({ run, size, shut, gap });
      let d = world();
      // December is shut while the events happen and opens again at the end; November stays open, so the ledger start does not move
      if (shut) d = withMonth(d, "2026-12-01", "closed");
      const expected: string[] = [];
      let recorded = "";
      days.forEach((day, k) => {
        // recorded in true order; `gap` 0 posts in the very millisecond the event was recorded
        recorded = days.slice(0, k + 1).sort().pop()!;
        const createdAt = `${recorded}T${String(7 + 2 * k).padStart(2, "0")}:00:00.000Z`;
        const n = size[k]!;
        d = {
          ...d,
          movements: [...d.movements, row(`mv-${k}`, `${day}T${String(6 + 2 * k).padStart(2, "0")}:00:00.000Z`, n, { createdAt })],
          creditEntries: [...d.creditEntries, credit(`cr-${k}`, day, n * 100)],
          pointEntries: [...d.pointEntries, point(`pt-${k}`, day, n * 10)],
        };
        expected.push(cogs(day, n), issued(day, n * 100), takenBack(day, n * 10));
        const at = `${recorded}T${String(7 + 2 * k + gap).padStart(2, "0")}:00:00.000Z`;
        if (run[k] === "old") d = oldPost(d, at);
        if (run[k] === "new") d = post(d, at);
      });
      if (shut) d = withMonth(d, "2026-12-01", "open");
      d = post(d, "2027-01-05T06:00:00.000Z");
      histories++;

      expect(mine(d), what).toEqual([]);
      expect(refused(d), what).toEqual([]);
      const of = (account: string) => shape(d.journals.filter((j) => j.lines[0]!.account === account));
      expect(of("2300"), what).toEqual(expected.filter((x) => x.endsWith("2300 2400")).sort());
      expect(of("2410"), what).toEqual(expected.filter((x) => x.endsWith("2410 6000")).sort());
      const total = d.journals.filter((j) => j.lines[0]!.account === "5000").reduce((s, j) => s + j.lines[0]!.debit, 0);
      expect(total, what).toBe((size[0]! + size[1]! + size[2]!) * COST);
      // only an old journal may join shipments, so with none every shipment keeps its own date
      if (!run.includes("old")) expect(of("5000"), what).toEqual(expected.filter((x) => x.endsWith("5000 1300")).sort());
      expect(new Set(d.journals.map((j) => (j.source === "manual" ? "" : j.source.key))).size, what).toBe(d.journals.length);
    }
    expect(histories).toBe(runs.length * 8);
  }, 60_000);
});

describe("journals written by the code before", () => {
  it("one for two shipments, dated on the last, covers both; a back-dated row recorded later is offered on its own day", () => {
    const rows = [row("a", "2026-12-05T06:00:00.000Z", 2), row("b", "2026-12-08T06:00:00.000Z", 1)];
    const d = oldPost(world({ movements: rows }), "2026-12-09T06:00:00.000Z");
    expect(shape(d.journals)).toEqual([cogs("2026-12-08", 3)]);
    expect(mine(d)).toEqual([]);
    const late = { ...d, movements: [...d.movements, row("late", "2026-12-06T06:00:00.000Z", 1, { createdAt: "2026-12-10T06:00:00.000Z" })] };
    expect(shape(mine(late))).toEqual([cogs("2026-12-06", 1)]);
    expect(mine(post(late, "2026-12-11T06:00:00.000Z"))).toEqual([]);
  });

  it("three cancels, the first refused then: the old journal is the second one's, and the first and third are offered", () => {
    const entries = [credit("cr-1", "2026-12-05", 700), credit("cr-2", "2027-01-02", 700), credit("cr-3", "2027-01-02", 300)];
    const shut = oldPost(withMonth(world({ creditEntries: entries }), "2026-12-01", "closed"), "2027-01-02T12:00:00.000Z");
    expect(shape(shut.journals)).toEqual([issued("2027-01-02", 700)]);
    expect(shape(mine(shut))).toEqual([issued("2027-01-02", 300)]);
    expect(refused(shut).map((e) => [e.sourceId, e.date])).toEqual([["WEB-1:cr-1", "2026-12-05"]]);
    expect(shape(mine(withMonth(shut, "2026-12-01", "open")))).toEqual([issued("2026-12-05", 700), issued("2027-01-02", 300)]);
  });

  it("the whole seed posted by the old code before this change is not offered again, whatever the clock said", () => {
    // seeded rows are all recorded on 1 Jan 2026; a journal may even be made before the seeded dates
    for (const at of ["2026-10-20T06:00:00.000Z", "2026-12-26T06:00:00.000Z"]) {
      const d = oldPost(seed, at);
      expect(d.journals.length).toBeGreaterThan(30);
      expect(mine(d)).toEqual([]);
      const later = { ...d, movements: [...d.movements, row("mv-new", "2026-12-26T09:00:00.000Z", 1, { refId: "ord-seed-35", skuId: "sku-pace-tee-charcoal-xxl" })] };
      expect(mine(later).map((x) => [x.date, x.source])).toEqual([["2026-12-26", { type: "cogs", id: "ord-seed-35", key: "cogs:ord-seed-35:co-in:2026-12-26T09:00:00.000Z" }]]);
    }
  });

  it("the seed never posted gives the same journals as the old code, store tags included (AC 8)", () => {
    const flat = (js: readonly { companyId: string; date: string; memo: string; lines: unknown }[]) => js.map((j) => JSON.stringify([j.companyId, j.date, j.memo, j.lines])).sort();
    expect(flat(mine(seed))).toEqual(flat(oldJournals(seed, "2026-12-14T10:00:00.000Z")));
  });
});

describe("through the stores", () => {
  it("a later shipment, cancel and return of orders posted by the old code each post once; a second run posts nothing", async () => {
    // the old journals are in the store, then the app is updated
    for (const j of oldJournals(seed, "2026-12-14T10:00:00.000Z")) await journalRepo.createWithId(j.number, j);
    await postNewEvents(finance);
    const before = (await journalRepo.list({ pageSize: 10_000 })).items;

    const { id: _i, createdAt: _c, updatedAt: _u, ...sale } = row("x", "2026-12-20T06:00:00.000Z", 1, { refId: "ord-seed-35", skuId: "sku-shift-hoodie-ember-s", locationId: "loc-store-bandra" });
    await ledgerRepo.append([sale]);
    const { id: _a, ...c1 } = credit("x", "2026-12-20", 40, "WEB-T1");
    const { id: _b, ...p1 } = point("x", "2026-12-20", 7, "reverse", "WEB-T1");
    for (let i = 0; i < 2; i++) {
      await creditRepo.create(c1 as never);
      await pointsRepo.create(p1 as never);
    }
    expect((await postNewEvents(finance)).posted).toBe(5);
    const added = (await journalRepo.list({ pageSize: 10_000 })).items.slice(before.length);
    expect(shape(added.filter((j) => j.lines[0]!.account !== "5000"))).toEqual([takenBack("2026-12-20", 7), takenBack("2026-12-20", 7), issued("2026-12-20", 40), issued("2026-12-20", 40)].sort());
    expect(added.filter((j) => j.lines[0]!.account === "5000").map((j) => j.source)).toEqual([{ type: "cogs", id: "ord-seed-35", key: "cogs:ord-seed-35:co-in:2026-12-20T06:00:00.000Z" }]);
    expect((await postNewEvents(finance)).posted).toBe(0);
  }, 60_000);

  it("a month closed between the list and the posting: each event is an exception once, under the id the list gives it", async () => {
    const d = world({
      movements: [row("a", "2026-12-05T06:00:00.000Z", 1), row("b", "2026-12-05T09:00:00.000Z", 1)],
      creditEntries: [credit("cr-1", "2026-12-05", 5), credit("cr-2", "2026-12-05", 5)],
      pointEntries: [point("pt-1", "2026-12-05", 5), point("pt-2", "2026-12-05", 5)],
    });
    const pending = { drafts: mine(d), exceptions: [] };
    await periodRepo.update("co-in-2026-09", { status: "closed" });
    const run = await postDrafts(pending, finance);
    expect(run.posted).toBe(0);
    const ids = ["WEB-1:cr-1", "WEB-1:cr-2", "WEB-1:reverse:pt-1", "WEB-1:reverse:pt-2", "so-1:2026-12-05T06:00:00.000Z", "so-1:2026-12-05T09:00:00.000Z"];
    expect(run.exceptions.map((e) => e.sourceId).sort()).toEqual(ids);
    expect(refused(withMonth(d, "2026-12-01", "closed")).map((e) => e.sourceId).sort()).toEqual(ids);
  });

  it("each event counts as not posted in its own month", async () => {
    const waiting = async (id: string) => Number(/^(\d+) source event/.exec((await closeCheck(id)).items.find((i) => i.key === "posted")!.problems[0] ?? "0 source event")![1]);
    const months = ["co-in-2026-09", "co-in-2026-10"];
    const before = [await waiting(months[0]!), await waiting(months[1]!)];
    for (const [at, amount] of [["2026-12-30", 10], ["2026-12-31", 10], ["2027-01-01", 10]] as const) {
      const { id: _a, ...entry } = credit("x", at, amount, "WEB-T2");
      await creditRepo.create(entry as never);
    }
    expect([await waiting(months[0]!), await waiting(months[1]!)]).toEqual([before[0]! + 2, before[1]! + 1]);
  });
});

describe("dates, months and the ledger start", () => {
  it("a shipment late on 31 Dec UTC belongs to 1 Jan in India, a month after its order's first", () => {
    const d = world({ movements: [row("a", "2026-12-31T18:29:00.000Z", 1), row("b", "2026-12-31T18:30:00.000Z", 2)] });
    expect(shape(mine(d))).toEqual([cogs("2026-12-31", 1), cogs("2027-01-01", 2)]);
  });

  it("a shipment before the ledger start is opening history, the later one posts", () => {
    const d = world({ movements: [row("a", "2026-10-31T06:00:00.000Z", 2), row("b", "2026-12-05T06:00:00.000Z", 1)] }, [buy("s", "2026-10-01", 100, 800)]);
    expect(shape(mine(d))).toEqual([cogs("2026-12-05", 1)]);
    expect(refused(d)).toEqual([]);
    expect(shape(mine(post(d, "2026-12-06T06:00:00.000Z")))).toEqual([]);
  });

  it("a selling lock refuses the credit and points up to its day only", () => {
    const d = world({ creditEntries: [credit("cr-1", "2026-12-05", 9), credit("cr-2", "2026-12-06", 9)], pointEntries: [point("pt-1", "2026-12-05", 9), point("pt-2", "2026-12-06", 9)] });
    const locked = { ...d, locks: [{ companyId: "co-in", module: "selling" as const, through: "2026-12-05", history: [] }] };
    expect(shape(mine(locked))).toEqual([takenBack("2026-12-06", 9), issued("2026-12-06", 9)].sort());
    expect(refused(locked).map((e) => e.sourceId).sort()).toEqual(["WEB-1:cr-1", "WEB-1:reverse:pt-1"]);
    expect(shape(mine({ ...post(locked, "2026-12-07T06:00:00.000Z"), locks: [] }))).toEqual([takenBack("2026-12-05", 9), issued("2026-12-05", 9)].sort());
  });

  it("each shipment is valued at its own day's average (AC 6)", () => {
    // 100 at 800, 20 sold: 80 left = 64,000. 80 more at 1,000: 160 = 144,000, average 900.
    const d = world({ movements: [row("a", "2026-12-05T06:00:00.000Z", 20), row("b", "2026-12-08T06:00:00.000Z", 3)] }, [buy("s", "2026-11-30", 100, 800), buy("t", "2026-12-07", 80, 1000)]);
    expect(shape(mine(d))).toEqual(["2026-12-05 1600000 5000 1300", "2026-12-08 270000 5000 1300"]);
    const first = { ...d, journals: oldJournals({ ...d, movements: d.movements.filter((m) => m.id !== "b") }, "2026-12-05T11:00:00.000Z") };
    expect(shape(mine(first))).toEqual(["2026-12-08 270000 5000 1300"]);
  });
});

describe("whose event it is", () => {
  it("two owners in one shipment give two journals in their own books, and an old one covers only its own", () => {
    // Singapore holds 100 pieces at SGD 10
    const d = world({ movements: [row("in", "2026-12-05T06:00:00.000Z", 1), row("sg", "2026-12-05T06:00:00.000Z", 2, { ownerId: "co-sg" })] }, [buy("s", "2026-11-30", 100, 800), buy("g", "2026-11-30", 100, 10, "co-sg", "SGD")]);
    const byBook = (x: PostingData) => mine(x).map((j) => [j.companyId, j.lines[0]!.debit]).sort();
    expect(byBook(d)).toEqual([["co-in", 80_000], ["co-sg", 2_000]]);
    const old = oldJournals(d, "2026-12-05T11:00:00.000Z").filter((j) => j.companyId === "co-in");
    expect(old).toHaveLength(1);
    expect(byBook({ ...d, journals: old })).toEqual([["co-sg", 2_000]]);
  });

  it("orders whose numbers begin alike or contain a colon keep their own journals", () => {
    const refs = ["WEB-1", "WEB-10", "WEB-1:2"];
    const d = world({
      movements: refs.map((refId, i) => row(`m${i}`, "2026-12-05T06:00:00.000Z", i + 1, { refId })),
      creditEntries: refs.map((ref, i) => credit(`cr-${i}`, "2026-12-05", i + 1, ref)),
      pointEntries: refs.map((ref, i) => point(`pt-${i}`, "2026-12-05", i + 1, "reverse", ref)),
    });
    expect(mine(d)).toHaveLength(9);
    for (const [i, ref] of refs.entries()) {
      const one = { ...d, journals: oldJournals(d, "2026-12-05T11:00:00.000Z").filter((j) => j.source !== "manual" && j.source.id === ref) };
      expect(one.journals).toHaveLength(3);
      const left = refs.map((_, k) => k + 1).filter((n) => n !== i + 1);
      expect(shape(mine(one))).toEqual(left.flatMap((n) => [cogs("2026-12-05", n), issued("2026-12-05", n), takenBack("2026-12-05", n)]).sort());
    }
  });

  it("a till sale keeps its store on the cost line, a web order from the same place has none; old ones are covered", () => {
    const place = { locationId: "loc-store-bandra" };
    const d = world({ movements: [row("t", "2026-12-05T06:00:00.000Z", 1, { ...place, refType: "pos-sale", refId: "BD-R-9" }), row("w1", "2026-12-05T06:00:00.000Z", 1, place), row("w2", "2026-12-06T06:00:00.000Z", 1, place)] });
    const lines = mine(d).map((x) => [x.source !== undefined && x.source.id, x.date, x.lines.map((l) => l.locationId)]);
    expect(lines).toHaveLength(3);
    expect(lines).toEqual(expect.arrayContaining([
      ["BD-R-9", "2026-12-05", ["loc-store-bandra", undefined]],
      ["so-1", "2026-12-05", [undefined, undefined]],
      ["so-1", "2026-12-06", [undefined, undefined]],
    ]));
    expect(mine(oldPost(d, "2026-12-06T07:00:00.000Z"))).toEqual([]);
  });

  it("a sale without an order number still shows as an event that cannot post", () => {
    // the ledger allows an empty reference; the old code listed it: "cogs: a stock movement has no reference."
    expect(refused(world({ movements: [row("a", "2026-12-05T06:00:00.000Z", 1, { refId: "" })] }))).toHaveLength(1);
  });
});

it("a reversed journal, old or new, is not offered again, and a later event still is", () => {
  const first = world({ movements: [row("a", "2026-12-05T06:00:00.000Z", 1), row("b", "2026-12-06T06:00:00.000Z", 1)], creditEntries: [credit("cr-1", "2026-12-05", 5)], pointEntries: [point("pt-1", "2026-12-05", 5)] });
  for (const how of [oldPost, post]) {
    const d = how(first, "2026-12-06T11:00:00.000Z");
    const reversals = d.journals.map((j) => {
      const r = reverseJournal(j, "2026-12-07", "u", "wrong", d.journals, "2026-12-07T06:00:00.000Z");
      if (!r.ok) throw new Error(r.error);
      return r.patch.journal;
    });
    const back = { ...d, journals: [...d.journals, ...store(reversals, "2026-12-07T06:00:00.000Z")] };
    expect(mine(back)).toEqual([]);
    const more = { ...back, movements: [...back.movements, row("c", "2026-12-08T06:00:00.000Z", 2)], creditEntries: [...back.creditEntries, credit("cr-2", "2026-12-05", 5)] };
    expect(shape(mine(more))).toEqual([cogs("2026-12-08", 2), issued("2026-12-05", 5)].sort());
  }
});

describe("late landed cost: sales of the posting day", () => {
  // freight of Rs 1,000 over 100 pieces: Rs 10 a piece
  const lc = {
    id: "lc-s", number: "LC-S", receiptId: "rcp-s", status: "posted", lineWeights: { "l-s": 5 }, charges: [{ kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" }],
    history: [{ at: "2026-12-05T16:00:00.000Z", by: "x", text: "x posted the landed cost." }],
  } as unknown as LandedCost;
  const rows = [row("a", "2026-12-05T06:00:00.000Z", 30), row("b", "2026-12-05T09:00:00.000Z", 10), row("c", "2026-12-05T15:00:00.000Z", 20)];
  const landed = (journals: Journal[]) => {
    const d = world({ movements: rows, landedCosts: [lc], journals });
    const lines = pendingPostings(d).drafts.find((x) => x.source.type === "landed-cost")!.lines.map((l) => [l.account, l.debit]);
    const form = goneCosts({ ...d, landedCosts: d.landedCosts! }, lc, "2026-12-05").map((g) => [g.amountMinor, g.gone, g.total]);
    return { lines, form };
  };

  it("an old journal of two shipments counts both, not the third", () => {
    const old = oldJournals(world({ movements: rows.slice(0, 2) }), "2026-12-05T11:00:00.000Z");
    expect(shape(old)).toEqual([cogs("2026-12-05", 40)]);
    expect(landed(old)).toEqual({ lines: [["1300", 60_000], ["5000", 40_000], ["2150", 0]], form: [[40_000, 40, 100]] });
  });

  it("a new journal of the middle shipment counts that one only, and old and new together count all", () => {
    const all = post(world({ movements: rows }), "2026-12-05T15:30:00.000Z").journals;
    expect(all).toHaveLength(3);
    const middle = all.filter((j) => j.lines[0]!.debit === 10 * COST);
    expect(landed(middle)).toEqual({ lines: [["1300", 90_000], ["5000", 10_000], ["2150", 0]], form: [[10_000, 10, 100]] });
    const old = oldJournals(world({ movements: rows.slice(0, 2) }), "2026-12-05T11:00:00.000Z");
    const third = all.filter((j) => j.lines[0]!.debit === 20 * COST);
    expect(landed([...old, ...third])).toEqual({ lines: [["1300", 40_000], ["5000", 60_000], ["2150", 0]], form: [[60_000, 60, 100]] });
  });
});
