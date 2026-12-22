import type { Ctx } from "@enzi/domain/procurement/requisition";

import { invoiceRepo } from "../buying/invoices/data";
import { tdsAtApproval } from "../buying/tds";
import { journalRepo } from "./data";
import { loadPostingData, pendingPostings, postNewEvents } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" };

const approve = async () => {
  const tds = await tdsAtApproval("invoice", "inv-000007");
  await invoiceRepo.update("inv-000007", { status: "approved", tds });
};
const posted = async () => (await journalRepo.list({ pageSize: 10_000 })).items.filter((j) => j.source !== "manual" && j.source.id === "inv-000007");

beforeEach(() => localStorage.clear());

describe("posting an invoice with TDS", () => {
  it("posts INV-000007 once, net of TDS", async () => {
    await approve();
    await postNewEvents(finance);
    const journals = await posted();
    expect(journals.map((j) => j.companyId).sort()).toEqual(["co-in", "co-sg"]);
    const inn = journals.find((j) => j.companyId === "co-in")!;
    expect(inn.lines.find((l) => l.account === "2500")!.credit).toBe(25956000);
    expect(inn.lines.find((l) => l.account === "2170")!.credit).toBe(504000);
    expect(journals.find((j) => j.companyId === "co-sg")!.lines.find((l) => l.account === "2000")!.fx).toEqual({ currency: "INR", amount: 25956000 });
    expect((await postNewEvents(finance)).posted).toBe(0);
    expect(await posted()).toHaveLength(2);
  });

  it("is an exception in a closed month", async () => {
    // Something is already in the books, so closing November does not move go-live past it.
    await postNewEvents(finance);
    await approve();
    const data = await loadPostingData();
    // Period ids count from April: 08 is November.
    const periods = data.periods.map((p) => (p.id === "co-in-2026-08" ? { ...p, status: "closed" as const } : p));
    const pending = pendingPostings({ ...data, periods });
    expect(pending.exceptions.find((e) => e.sourceId === "inv-000007")?.reason).toBe("co-in-2026-08 is closed; nothing can be posted on 2026-11-28.");
  });
});
