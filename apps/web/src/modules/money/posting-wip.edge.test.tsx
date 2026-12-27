import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { Movement } from "@enzi/domain/stock/ledger";

import { journalRepo } from "./data";
import { loadPostingData, pendingPostings, postDrafts, sourceHref, type PostingData } from "./posting";

// E19.2 runner edges (epic e19 §2.2 R5-R8, §2.3 R16, §6 E19.2 AC 3-5). Worked: JB 690 × ₹6 = 4,140.00; 60 kg jer-ember at 336,960.00 / 234.783 kg (1,080 m at 312, 4.6 m per kg) = 86,111.86.
beforeEach(() => localStorage.clear());

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-20T10:00:00.000Z" };
const AT = "2026-12-19T06:00:00.000Z";
const line = (orderId: string, qty: number, rate: number) => ({ orderId, orderNumber: orderId.toUpperCase(), jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty, rate });
const bill = (over: Partial<JobberBill> = {}): JobberBill =>
  ({ id: "jb-e", number: "JB-000009", supplierId: "sup-threadline", companyId: "co-in", supplierRef: "TE/1", billDate: "2026-12-15", taxPct: 5, status: "approved", history: [], createdAt: AT, updatedAt: AT, lines: [line("prd-5", 690, 6)], ...over }) as JobberBill;
const order = (over: Record<string, unknown>) => ({ id: "prd-5", number: "PRD-000005", status: "closed", ...over }) as unknown as ProductionOrder;
const closedOut = (at = "2026-12-18T06:00:00.000Z", id = "prd-5") => order({ id, number: `PRD-00000${id.slice(4)}`, closeOut: { rows: [], closedBy: "x", closedAt: at } });
const writtenOff = (at = AT) => order({ writeOff: { reason: "r", toLocationId: "loc-bhiwandi", back: [], written: [], by: "x", at } });
const mv = (o: Partial<Movement> = {}) =>
  ({ id: `mv-wip-${Math.random()}`, at: AT, skuId: "mat-jer-ember", qty: -60, ownerId: "co-in", kind: "consumption", refType: "production-order", refId: "prd-5", locationId: "loc-x", state: "ready", ...o }) as unknown as Movement;

type Pending = ReturnType<typeof pendingPostings>;
const drafts = (p: Pending, type: string) => p.drafts.filter((d) => d.source.type === type);
const excs = (p: Pending, type: string) => p.exceptions.filter((e) => e.sourceType === type);
const asJournals = (ds: Pending["drafts"], tag: string) =>
  ds.map((d, i) => ({ ...d, id: `je-${tag}-${i}`, number: `JE-${tag}-${i}`, by: "u", at: AT, status: "posted" })) as unknown as PostingData["journals"];
/** The data with the bill's own jobber-bill journals already posted (in memory). */
const billPosted = (data: PostingData, b: JobberBill): PostingData => {
  const jb = drafts(pendingPostings({ ...data, jobberBills: [b] }), "jobber-bill");
  expect(jb.length).toBeGreaterThan(0);
  return { ...data, journals: [...data.journals, ...asJournals(jb, b.id)], jobberBills: [b] };
};
const acct = (d: Pending["drafts"][number]) => d.lines.map((l) => [l.account, l.debit, l.credit]);

describe("R8 wait for the bill's own journal", () => {
  it("not listed until jobber-bill:<id> is posted, then listed", async () => {
    const data = { ...(await loadPostingData()), productionOrders: [closedOut()] };
    const before = pendingPostings({ ...data, jobberBills: [bill()] });
    expect(drafts(before, "wip-clearance")).toEqual([]);
    expect(excs(before, "wip-clearance")).toEqual([]);
    const after = pendingPostings(billPosted(data, bill()));
    expect(drafts(after, "wip-clearance").map((d) => d.source.id)).toEqual(["prd-5:jb-e"]);
  });

  it("only the SG intercompany half of an IN bill posted (no 1330 debit yet): still not listed, so 1330 cannot go negative", async () => {
    const data = { ...(await loadPostingData()), productionOrders: [closedOut()] };
    const jb = drafts(pendingPostings({ ...data, jobberBills: [bill()] }), "jobber-bill");
    const sgOnly = jb.filter((d) => d.companyId === "co-sg");
    expect(sgOnly).toHaveLength(1);
    expect(sgOnly[0]!.lines.some((l) => l.account === "1330")).toBe(false);
    const p = pendingPostings({ ...data, jobberBills: [bill()], journals: [...data.journals, ...asJournals(sgOnly, "sg")] });
    expect(drafts(p, "wip-clearance")).toEqual([]);
  });
});

describe("runner idempotency and 1330 through Post", () => {
  const balance1330 = async () =>
    (await journalRepo.list({ pageSize: 10_000 })).items
      .filter((j) => j.companyId === "co-in")
      .flatMap((j) => j.lines)
      .filter((l) => l.account === "1330")
      .reduce((s, l) => s + l.debit - l.credit, 0);
  const keysOf = async (type: string) => (await journalRepo.list({ pageSize: 10_000 })).items.flatMap((j) => (j.source !== "manual" && j.source.type === type ? [j.source.key] : []));
  const mine = (p: Pending) => ({ drafts: p.drafts.filter((d) => ["jobber-bill", "wip-clearance", "wip-write-off"].includes(d.source.type)), exceptions: [] });

  it("three runs post the bill, the write-off and the clearance each once; 1330 never goes below its start", async () => {
    const load = async (): Promise<PostingData> => {
      const d = await loadPostingData();
      return { ...d, jobberBills: [bill()], productionOrders: [writtenOff()], movements: [...d.movements, mv()] };
    };
    const start = await balance1330();

    const r1 = await postDrafts(mine(pendingPostings(await load())), finance);
    expect(r1.exceptions).toEqual([]);
    expect(await keysOf("wip-write-off")).toEqual(["wip-write-off:prd-5:co-in"]);
    expect(await keysOf("wip-clearance")).toEqual([]);
    expect(await balance1330()).toBe(start + 414000);

    const p2 = pendingPostings(await load());
    expect(drafts(p2, "wip-write-off")).toEqual([]);
    expect(drafts(p2, "capitalisation").filter((d) => d.source.id === "prd-5")).toEqual([]);
    expect(drafts(p2, "wip-clearance").map(acct)).toEqual([[["5300", 414000, 0], ["1330", 0, 414000]]]);
    await postDrafts(mine(p2), finance);
    expect(await keysOf("wip-clearance")).toEqual(["wip-clearance:prd-5:jb-e"]);
    expect(await balance1330()).toBe(start);

    const p3 = pendingPostings(await load());
    for (const t of ["jobber-bill", "wip-clearance", "wip-write-off", "capitalisation"]) {
      expect(drafts(p3, t).filter((d) => d.source.id.includes("prd-5") || d.source.id === "jb-e")).toEqual([]);
      expect(excs(p3, t).filter((e) => e.sourceId.includes("prd-5") || e.sourceId === "jb-e")).toEqual([]);
    }
    expect(await keysOf("wip-clearance")).toHaveLength(1);
    expect(await keysOf("wip-write-off")).toHaveLength(1);
  });
});

describe("closed period", () => {
  it("a clearance in a closed period is the existing exception linking to /making/wip; after reopen it drafts", async () => {
    const data = { ...billPosted(await loadPostingData(), bill()), productionOrders: [closedOut()] };
    const periods = data.periods.map((p) => (p.id === "co-in-2026-09" ? { ...p, status: "closed" as const } : p));
    const shut = pendingPostings({ ...data, periods });
    expect(drafts(shut, "wip-clearance")).toEqual([]);
    expect(excs(shut, "wip-clearance")).toMatchObject([
      { sourceId: "prd-5:jb-e", label: "WIP cleared PRD-000005 JB-000009", reason: "co-in-2026-09 is closed; nothing can be posted on 2026-12-18.", href: "/making/wip", companyId: "co-in", date: "2026-12-18" },
    ]);
    const open = pendingPostings(data);
    expect(excs(open, "wip-clearance")).toEqual([]);
    expect(drafts(open, "wip-clearance")).toHaveLength(1);
  });
});

describe("R5-R7 in the runner", () => {
  it("a bill with lines for two orders, only one closed: only that one clears, at its line total", async () => {
    const b = bill({ lines: [line("prd-5", 690, 6), line("prd-6", 100, 5)] });
    const data = { ...billPosted(await loadPostingData(), b), productionOrders: [closedOut(), order({ id: "prd-6", number: "PRD-000006", status: "in-production" })] };
    const d = drafts(pendingPostings(data), "wip-clearance");
    expect(d.map((x) => x.source.id)).toEqual(["prd-5:jb-e"]);
    expect(acct(d[0]!)).toEqual([["1300", 414000, 0], ["1330", 0, 414000]]);
  });

  it("a bill dated after the close clears on the bill date", async () => {
    const b = bill({ billDate: "2026-12-20" });
    const d = drafts(pendingPostings({ ...billPosted(await loadPostingData(), b), productionOrders: [closedOut("2026-12-18T06:00:00.000Z")] }), "wip-clearance");
    expect(d.map((x) => x.date)).toEqual(["2026-12-20"]);
  });

  it("an SG bill closed out debits 1320 in the SG book", async () => {
    const b = bill({ companyId: "co-sg" });
    const d = drafts(pendingPostings({ ...billPosted(await loadPostingData(), b), productionOrders: [closedOut()] }), "wip-clearance");
    expect(d).toHaveLength(1);
    expect(d[0]!.companyId).toBe("co-sg");
    expect(d[0]!.lines.map((l) => l.account)).toEqual(["1320", "1330"]);
  });
});

describe("R16 write-off sources in the runner", () => {
  it("a closed-out order's consumption is still Capitalisation; a written-off one's never is", async () => {
    const base = await loadPostingData();
    const co = pendingPostings({ ...base, productionOrders: [closedOut()], movements: [...base.movements, mv()] });
    expect(drafts(co, "capitalisation").filter((d) => d.source.id === "prd-5")).toHaveLength(1);
    const wo = pendingPostings({ ...base, productionOrders: [writtenOff()], movements: [...base.movements, mv()] });
    expect(wo.drafts.filter((d) => /^Capitalisation prd-5/.test(d.memo) || (d.source.type === "capitalisation" && d.source.id === "prd-5"))).toEqual([]);
    expect(wo.exceptions.filter((e) => e.label === "Capitalisation prd-5")).toEqual([]);
    expect(drafts(wo, "wip-write-off").map(acct)).toEqual([[["5300", 8611186, 0], ["1310", 0, 8611186]]]);
  });

  it("everything returned: no wip-write-off, but job work still clears to 5300", async () => {
    const base = billPosted(await loadPostingData(), bill());
    const back = [mv({ kind: "transfer-out", qty: -100, state: "ready" } as Partial<Movement>), mv({ kind: "transfer-in", qty: 100, locationId: "loc-bhiwandi" } as Partial<Movement>)];
    const p = pendingPostings({ ...base, productionOrders: [writtenOff()], movements: [...base.movements, ...back] });
    expect(drafts(p, "wip-write-off")).toEqual([]);
    expect(excs(p, "wip-write-off")).toEqual([]);
    expect(drafts(p, "wip-clearance").map(acct)).toEqual([[["5300", 414000, 0], ["1330", 0, 414000]]]);
  });

  it("a material with no cost is the existing 'No cost for …' exception linking to /making/wip", async () => {
    const base = await loadPostingData();
    const p = pendingPostings({ ...base, productionOrders: [writtenOff()], movements: [...base.movements, mv({ skuId: "mat-none-e19" })] });
    expect(drafts(p, "wip-write-off")).toEqual([]);
    expect(excs(p, "wip-write-off")).toMatchObject([{ sourceId: "prd-5", label: "WIP write-off PRD-000005", href: "/making/wip", companyId: "co-in", reason: expect.stringMatching(/No cost for mat-none-e19/) }]);
    expect(excs(p, "capitalisation").filter((e) => e.sourceId === "prd-5")).toEqual([]);
  });
});

describe("seed and links (AC 4)", () => {
  it("the seed lists no wip source, and the list equals the one without production orders", async () => {
    const data = await loadPostingData();
    const p = pendingPostings(data);
    expect([...p.drafts.map((d) => d.source.type), ...p.exceptions.map((e) => e.sourceType)].filter((t) => t.startsWith("wip-"))).toEqual([]);
    expect(p).toEqual(pendingPostings({ ...data, productionOrders: [] }));
  });

  it("both types link to /making/wip whatever the id", () => {
    expect(sourceHref("wip-clearance", "prd-5:jb-e")).toBe("/making/wip");
    expect(sourceHref("wip-write-off", "prd-5")).toBe("/making/wip");
  });
});
