import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { postTillClose } from "@enzi/domain/finance/post-selling";
import { demoSettlementCsv, matchRows } from "@enzi/domain/finance/settlement";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, postJournals } from "../data";
import { orderRepo } from "../../selling/orders/data";
import { sessionRepo } from "../../selling/till/data";
import { DayClose } from "./day-close";
import { Settlements } from "./settlements";
import { dayClose, depositRepo, importSettlement, postSettlement, recordDeposit, rowPosted, settlementRepo } from "./data";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const store: Ctx = { user: { id: "usr-priya", name: "Priya Nair", role: "store" }, at: "2026-12-14T10:00:00.000Z" };
const ALL = { pageSize: 10_000 };

beforeEach(() => localStorage.clear());

async function postClose(id: string) {
  const s = (await sessionRepo.get(id))!;
  const made = postTillClose(s);
  if (!made || "refusal" in made) throw new Error("no draft");
  await postJournals([made.draft], finance);
}

describe("seeded settlement", () => {
  it("is consistent with the matcher: three matched rows, one unmatched, none posted", async () => {
    const [stl] = (await settlementRepo.list(ALL)).items;
    expect(stl.id).toBe("STL-000001");
    const orders = (await orderRepo.list(ALL)).items;
    const sessions = (await sessionRepo.list(ALL)).items;
    const again = matchRows(stl.rows, { orders, tillSessions: sessions });
    expect(again.map((r) => r.status)).toEqual(stl.rows.map((r) => r.status));
    expect(stl.rows.filter((r) => r.status === "unmatched")).toHaveLength(1);
    const journals = (await journalRepo.list(ALL)).items;
    expect(stl.rows.some((r) => rowPosted(journals, r.ref))).toBe(false);
  });

  it("posts its matched rows once", async () => {
    const [stl] = (await settlementRepo.list(ALL)).items;
    expect(await postSettlement(stl, finance)).toEqual({ ok: true, posted: 3 });
    expect(await postSettlement(stl, finance)).toEqual({ ok: true, posted: 0 });
  });
});

describe("deposit", () => {
  it("needs a posted close, posts once, and a session cannot be deposited twice", async () => {
    expect(await recordDeposit({ sessionIds: ["ses-seed-05"], on: "2026-12-14" }, finance)).toMatchObject({ ok: false });
    await postClose("ses-seed-05");
    const rows = dayClose((await sessionRepo.list(ALL)).items, (await journalRepo.list(ALL)).items, []);
    expect(rows.find((r) => r.session.id === "ses-seed-05")).toMatchObject({ posted: true, inTransit: true, cash: 1039700 });
    const [a, b] = await Promise.all([recordDeposit({ sessionIds: ["ses-seed-05"], on: "2026-12-14" }, finance), recordDeposit({ sessionIds: ["ses-seed-05"], on: "2026-12-14" }, finance)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect((await depositRepo.list(ALL)).items).toMatchObject([{ id: "DEP-000001", amount: 10397 }]);
    expect((await journalRepo.list(ALL)).items.filter((j) => j.source !== "manual" && j.source.type === "deposit")).toHaveLength(1);
  });

  it("nets a session that brought in more change than it has left", async () => {
    const counted = { cash: 2200, card: 0, upi: 0, "store-credit": 0, points: 0 };
    const move = (reason: "change" | "expense", amount: number) => ({ at: "2026-12-14T06:00:00.000Z", by: "Sujith", reason, amount, note: "n" });
    await sessionRepo.update("ses-seed-06", { counted, expected: counted, cashMoves: [move("change", 1000), move("expense", 800)] });
    await postClose("ses-seed-05");
    await postClose("ses-seed-06");
    const rows = dayClose((await sessionRepo.list(ALL)).items, (await journalRepo.list(ALL)).items, []);
    expect(rows.find((r) => r.session.id === "ses-seed-06")).toMatchObject({ inTransit: true, cash: -80000 });
    expect(await recordDeposit({ sessionIds: ["ses-seed-05", "ses-seed-06"], on: "2026-12-14" }, finance)).toMatchObject({ ok: true, deposit: { amount: 9597 } }); // 10397 - 800
  });

  it("is refused for a user without money.post and for two stores", async () => {
    await postClose("ses-seed-05");
    await postClose("ses-seed-08");
    expect(await recordDeposit({ sessionIds: ["ses-seed-05"], on: "2026-12-14" }, store)).toMatchObject({ ok: false });
    expect(await recordDeposit({ sessionIds: ["ses-seed-05", "ses-seed-08"], on: "2026-12-14" }, finance)).toMatchObject({ ok: false, error: expect.stringContaining("one store") });
    expect((await depositRepo.list(ALL)).items).toHaveLength(0);
  });

  it("removes the deposit when its journal is refused (closed period)", async () => {
    await postClose("ses-seed-05");
    expect(await recordDeposit({ sessionIds: ["ses-seed-05"], on: "2026-10-15" }, finance)).toMatchObject({ ok: false });
    expect((await depositRepo.list(ALL)).items).toHaveLength(0);
  });
});

describe("import", () => {
  it("stores STL-000002 and posts the matched demo rows; a second import of the same file matches nothing", async () => {
    const orders = (await orderRepo.list(ALL)).items;
    const csv = demoSettlementCsv(orders.slice(0, 6), "2026-12-12", new Set(["DEMO-PAY-100230", "DEMO-PAY-100231", "DEMO-PAY-100232"]));
    const res = await importSettlement({ text: csv }, finance);
    expect(res).toMatchObject({ ok: true, posted: 3 });
    const again = await importSettlement({ text: csv }, finance);
    expect(again).toMatchObject({ ok: true, posted: 0 });
    expect(again.ok && again.settlement.rows.every((r) => r.status === "unmatched")).toBe(true);
  });

  it("refuses a bad file and a non-finance user without writing", async () => {
    expect(await importSettlement({ text: "nope" }, finance)).toMatchObject({ ok: false });
    expect(await importSettlement({ text: "ref,gross,fee,feeGst,net,payoutOn\nX,1,0,0,1,2026-12-12" }, store)).toMatchObject({ ok: false });
    expect((await settlementRepo.list(ALL)).items).toHaveLength(1);
  });

  it("writes nothing when a matched row falls in a closed period", async () => {
    const orders = (await orderRepo.list(ALL)).items;
    const csv = demoSettlementCsv(orders.slice(3, 4), "2026-10-12");
    expect(await importSettlement({ text: csv }, finance)).toMatchObject({ ok: false });
    expect((await settlementRepo.list(ALL)).items).toHaveLength(1);
    expect((await journalRepo.list(ALL)).items).toHaveLength(0);
  });
});

describe("screens", () => {
  const wrap = (ui: React.ReactNode) => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    return render(<AppProviders>{ui}</AppProviders>);
  };
  it("lists closed sessions and the seeded exceptions", async () => {
    wrap(<><DayClose /><Settlements /></>);
    expect(await screen.findByText("ses-seed-05")).toBeInTheDocument();
    expect(await screen.findByText("STL-000001")).toBeInTheDocument();
    expect(await screen.findByText(/No order or till session has this ref/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record bank deposit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load demo settlement file" })).toBeInTheDocument();
  });
});
