import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { jobberBillRepo } from "../buying/jobber-bills/data";
import { journalRepo } from "./data";
import { loadPostingData, pendingPostings, postNewEvents, sourceHref, type PostingData } from "./posting";

// E18.5 AC2 / R25: approved jobber bills become `jobber-bill` sources of "Post new events".
// Worked: 690 × ₹6 = 4,140.00; GST 207.00; total 4,347.00 → Dr 1330 / Dr 1400 / Cr 2500 in the IN book (minor units below).

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-19T10:00:00.000Z" };

const BILL: Omit<JobberBill, "id" | "createdAt" | "updatedAt"> = {
  number: "JB-000001",
  supplierId: "sup-threadline",
  companyId: "co-in",
  supplierRef: "TE/118",
  billDate: "2026-12-15",
  taxPct: 5,
  lines: [{ orderId: "prd-000005", orderNumber: "PRD-000005", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 6 }],
  status: "approved",
  history: [],
};
const inMemory = (over: Partial<JobberBill> = {}): JobberBill => ({ ...BILL, id: "jb-1", createdAt: finance.at, updatedAt: finance.at, ...over });

const jbDrafts = (data: PostingData) => pendingPostings(data).drafts.filter((d) => d.source.type === "jobber-bill");
const jbExceptions = (data: PostingData) => pendingPostings(data).exceptions.filter((e) => e.sourceType === "jobber-bill");
const jbJournals = async () => (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.source !== "manual" && j.source.type === "jobber-bill");

beforeEach(() => localStorage.clear());

describe("R25 jobber bills in pendingPostings", () => {
  it("a recorded bill is not a source: no draft and no exception", async () => {
    const data = await loadPostingData();
    const d = { ...data, jobberBills: [inMemory({ status: "recorded" })] };
    expect(jbDrafts(d)).toEqual([]);
    expect(jbExceptions(d)).toEqual([]);
  });

  it("no jobberBills at all (older data shape) gives no jobber-bill source", async () => {
    const { jobberBills: _skip, ...rest } = await loadPostingData();
    expect(jbDrafts(rest)).toEqual([]);
  });

  it("an approved IN bill drafts Dr 1330 414000 · Dr 1400 20700 · Cr 2500 434700 on the bill date, plus the SG pair", async () => {
    const data = await loadPostingData();
    const drafts = jbDrafts({ ...data, jobberBills: [inMemory()] });
    const inBook = drafts.find((x) => x.companyId === "co-in")!;
    expect(inBook.date).toBe("2026-12-15");
    expect(inBook.source.id).toBe("jb-1");
    expect(inBook.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["1330", 414000, 0],
      ["1400", 20700, 0],
      ["2500", 0, 434700],
    ]);
    const sg = drafts.find((x) => x.companyId === "co-sg")!;
    expect(sg.lines.map((l) => l.account)).toEqual(["1250", "2000"]);
    expect(sg.lines[0]!.debit).toBe(sg.lines[1]!.credit);
    expect(sg.lines[0]!.debit).toBeGreaterThan(0);
    expect(drafts).toHaveLength(2);
  });

  it("a bill already posted (journal with its source key) is not drafted again", async () => {
    const data = await loadPostingData();
    const first = jbDrafts({ ...data, jobberBills: [inMemory()] });
    const posted = first.map((d, i) => ({ ...d, id: `je-${i}`, number: `JE-X-${i}`, by: "usr-farah", at: finance.at, status: "posted" })) as unknown as PostingData["journals"];
    expect(jbDrafts({ ...data, journals: [...data.journals, ...posted], jobberBills: [inMemory()] })).toEqual([]);
  });

  it("a stored chart without 1330 lists the bill as an exception with the account sentence and the list-page link, not a crash", async () => {
    const data = await loadPostingData();
    const chart = data.chart!.filter((a) => a.code !== "1330");
    const ex = jbExceptions({ ...data, chart, jobberBills: [inMemory()] });
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ sourceId: "jb-1", label: "Jobber bill JB-000001", href: "/buying/jobber-bills", companyId: "co-in", date: "2026-12-15" });
    expect(ex[0]!.reason).toMatch(/account 1330 is not in the chart/);
    expect(jbDrafts({ ...data, chart, jobberBills: [inMemory()] })).toEqual([]);
  });

  it("a missing INR→SGD rate lists the bill as an exception with a reason, not a crash", async () => {
    const data = await loadPostingData();
    const rates = data.rates.filter((r) => !(r.from === "INR" && r.to === "SGD") && !(r.from === "SGD" && r.to === "INR"));
    const ex = jbExceptions({ ...data, rates, jobberBills: [inMemory()] });
    expect(ex).toHaveLength(1);
    expect(ex[0]!.reason.length).toBeGreaterThan(0);
    expect(ex[0]!.href).toBe("/buying/jobber-bills");
    expect(jbDrafts({ ...data, rates, jobberBills: [inMemory()] })).toEqual([]);
  });

  it("a bill dated before the IN go-live is opening history: no draft, no exception", async () => {
    const data = await loadPostingData();
    const before = pendingPostings(data).earlier?.["co-in"] ?? 0;
    const d = { ...data, jobberBills: [inMemory({ billDate: "2026-10-31" })] };
    expect(jbDrafts(d)).toEqual([]);
    expect(jbExceptions(d)).toEqual([]);
    expect(pendingPostings(d).earlier?.["co-in"]).toBe(before + 1);
  });
});

describe("R25 through the store and Post new events", () => {
  it("loadPostingData reads the jobber-bills store", async () => {
    const saved = await jobberBillRepo.create(BILL);
    expect((await loadPostingData()).jobberBills?.map((b) => b.id)).toEqual([saved.id]);
  });

  it("a stored recorded bill is not posted; once approved it posts once and a re-run does not post it twice", async () => {
    const saved = await jobberBillRepo.create({ ...BILL, status: "recorded" });
    await postNewEvents(finance);
    expect(await jbJournals()).toHaveLength(0);

    await jobberBillRepo.update(saved.id, { status: "approved" });
    await postNewEvents(finance);
    const after = await jbJournals();
    expect(after.map((j) => j.companyId).sort()).toEqual(["co-in", "co-sg"]);
    const inJ = after.find((j) => j.companyId === "co-in")!;
    expect(inJ.lines.find((l) => l.account === "1330")?.debit).toBe(414000);
    expect(inJ.memo).toBe("JB-000001 approved");

    const again = await postNewEvents(finance);
    expect(again.exceptions.filter((e) => e.sourceType === "jobber-bill")).toEqual([]);
    expect(await jbJournals()).toHaveLength(2);
  });
});

describe("sourceHref", () => {
  it("links a jobber-bill source to the list page, whatever the id; an unknown type has no link", () => {
    expect(sourceHref("jobber-bill", "jb-1")).toBe("/buying/jobber-bills");
    expect(sourceHref("jobber-bill", "")).toBe("/buying/jobber-bills");
    expect(sourceHref("no-such-type", "x")).toBeUndefined();
  });
});
