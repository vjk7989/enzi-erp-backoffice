import type { Actor } from "@enzi/domain/procurement/requisition";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { styleRepo } from "../../stock/styles/data";
import { transferRepo } from "../../stock/transfers/data";
import { makeTransferDoc, prepareDispatchDocs, saveEwb, transferDocRepo } from "./data";

const warehouse: Actor = { id: "usr-rajesh", name: "Warehouse user", role: "warehouse" };
const founder: Actor = { id: "usr-sujith", name: "Founder user", role: "founder" };
const qc: Actor = { id: "usr-meera", name: "QC user", role: "qc" };
const store: Actor = { id: "usr-priya", name: "Store user", role: "store" };
const ALL = { pageSize: 1000 };
const docs = async () => (await transferDocRepo.list(ALL)).items;

async function pick(id: string, lines?: { skuId: string; qty: number }[]) {
  const t = (await transferRepo.get(id))!;
  await transferRepo.update(id, { status: "picked", lines: (lines ?? t.lines).map((x) => ({ skuId: x.skuId, qty: x.qty, pickedQty: x.qty })) });
}
/** TR-000006 as the 50-piece e2e transfer, worth ₹58,800. */
const big = () => pick("tr-seed-6", [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }]);

async function prepared(ids: string[], madeBy?: string) {
  const r = await prepareDispatchDocs(ids, madeBy);
  if ("error" in r) throw new Error(r.error);
  return r;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
});

describe("prepareDispatchDocs: all or nothing (R8)", () => {
  it("a big transfer listed first still blocks the small one after it, and no doc is stored", async () => {
    await big();
    await pick("tr-seed-5");
    const r = await prepareDispatchDocs(["tr-seed-6", "tr-seed-5"]);
    expect(r).toEqual({
      error: "TR-000006 is worth ₹58,800, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.",
    });
    expect("commit" in r).toBe(false);
    expect(await docs()).toHaveLength(0);
  });

  it("an empty id list gives a commit that writes nothing", async () => {
    await pick("tr-seed-5");
    await (await prepared([])).commit();
    expect(await docs()).toHaveLength(0);
  });

  it("an unknown id and an empty-string id are skipped; the known one is still made", async () => {
    await pick("tr-seed-5");
    await (await prepared(["nope", "", "tr-seed-5"])).commit();
    expect((await docs()).map((d) => d.transferId)).toEqual(["tr-seed-5"]);
  });

  it("a duplicated id makes one doc", async () => {
    await pick("tr-seed-5");
    await (await prepared(["tr-seed-5", "tr-seed-5"])).commit();
    expect(await docs()).toHaveLength(1);
  });

  it("transfers that are not picked are skipped: requested, and dispatched with no doc", async () => {
    // tr-seed-3 is dispatched and crosses GSTINs; tr-seed-7 is requested and crosses GSTINs
    await (await prepared(["tr-seed-3", "tr-seed-7"])).commit();
    expect(await docs()).toHaveLength(0);
  });

  it("a big transfer that is not picked is skipped, not refused", async () => {
    await transferRepo.update("tr-seed-6", { status: "requested", lines: [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }] });
    expect("commit" in (await prepareDispatchDocs(["tr-seed-6"]))).toBe(true);
  });

  it("commit twice over two transfers stores one doc each", async () => {
    await pick("tr-seed-5");
    await pick("tr-seed-7");
    const r = await prepared(["tr-seed-5", "tr-seed-7"]);
    await r.commit();
    await r.commit();
    const all = await docs();
    expect(all.map((d) => d.transferId).sort()).toEqual(["tr-seed-5", "tr-seed-7"]);
  });

  it("two commits in parallel still store one doc each", async () => {
    await pick("tr-seed-5");
    await pick("tr-seed-7");
    const a = await prepared(["tr-seed-5", "tr-seed-7"]);
    const b = await prepared(["tr-seed-7", "tr-seed-5"]);
    await Promise.all([a.commit(), b.commit()]);
    expect(await docs()).toHaveLength(2);
  });

  it("a doc made in between is reused, and the other transfer gets the next number", async () => {
    await pick("tr-seed-5");
    await pick("tr-seed-7");
    const r = await prepared(["tr-seed-5", "tr-seed-7"], "Warehouse user");
    const made = await makeTransferDoc("tr-seed-7", warehouse);
    if (!made.ok) throw new Error(made.error);
    await r.commit();
    const all = await docs();
    expect(all).toHaveLength(2);
    expect(all.find((d) => d.transferId === "tr-seed-7")).toMatchObject({ id: made.doc.id, number: "ST27-000001" });
    expect(all.find((d) => d.transferId === "tr-seed-5")).toMatchObject({ number: "ST27-000002", madeBy: "Warehouse user" });
  });

  it("the series runs ST27-000001 then ST27-000002 in the order of the ids", async () => {
    await pick("tr-seed-5");
    await pick("tr-seed-7");
    await (await prepared(["tr-seed-7", "tr-seed-5"])).commit();
    const byTransfer = Object.fromEntries((await docs()).map((d) => [d.transferId, d.number]));
    expect(byTransfer).toEqual({ "tr-seed-7": "ST27-000001", "tr-seed-5": "ST27-000002" });
  });

  it("with no madeBy the doc is stored with an empty madeBy", async () => {
    await pick("tr-seed-5");
    await (await prepared(["tr-seed-5"])).commit();
    expect((await docs())[0]!.madeBy).toBe("");
  });
});

describe("R5 snapshot", () => {
  it("changing the style cost and the transfer lines after making the doc changes nothing stored", async () => {
    await pick("tr-seed-5");
    const a = await makeTransferDoc("tr-seed-5", warehouse);
    if (!a.ok) throw new Error(a.error);
    const before = (await docs())[0]!;
    await styleRepo.update("sty-pace-tee", { cost: 5000 });
    await pick("tr-seed-5", [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }]);
    const again = await makeTransferDoc("tr-seed-5", warehouse);
    if (!again.ok) throw new Error(again.error);
    expect(again.doc).toEqual(before);
    expect((await docs())[0]).toEqual(before);
    expect(before.total).toBe(23814);
    expect(before.lines).toHaveLength(3);
  });

  it("the dispatch check reads the stored total, not the changed lines", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    await pick("tr-seed-5", [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }]); // would be ₹58,800 if rebuilt
    expect("commit" in (await prepareDispatchDocs(["tr-seed-5"]))).toBe(true);
  });
});

describe("saveEwb edges", () => {
  const full = { vehicleNo: "MH04AB1234", transporter: "Swift", distanceKm: 1400, ewbNo: "123456789012" };

  it("a save is a whole replace: omitted or empty fields are cleared (R6 'empty fields are allowed')", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    expect(await saveEwb("tr-seed-5", full, warehouse)).toMatchObject({ ok: true, doc: { ewb: full } });
    const r = await saveEwb("tr-seed-5", { distanceKm: "30", vehicleNo: "" }, warehouse);
    if (!r.ok) throw new Error(r.error);
    expect(r.doc.ewb).toEqual({ distanceKm: 30 });
    expect((await docs())[0]!.ewb).toEqual({ distanceKm: 30 });
  });

  it("distance accepts the boundaries 1 and 4000 and refuses 4001 and 1.5", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    expect(await saveEwb("tr-seed-5", { distanceKm: "1" }, warehouse)).toMatchObject({ ok: true, doc: { ewb: { distanceKm: 1 } } });
    expect(await saveEwb("tr-seed-5", { distanceKm: "4000" }, warehouse)).toMatchObject({ ok: true, doc: { ewb: { distanceKm: 4000 } } });
    const bad = { ok: false, error: "Enter the distance in whole km, from 1 to 4000." };
    expect(await saveEwb("tr-seed-5", { distanceKm: "4001" }, warehouse)).toEqual(bad);
    expect(await saveEwb("tr-seed-5", { distanceKm: "1.5" }, warehouse)).toEqual(bad);
    expect((await docs())[0]!.ewb).toEqual({ distanceKm: 4000 });
  });

  it("refuses a cancelled transfer and keeps the stored fields", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    await saveEwb("tr-seed-5", full, warehouse);
    await transferRepo.update("tr-seed-5", { status: "cancelled" });
    const r = await saveEwb("tr-seed-5", { distanceKm: 20 }, founder);
    expect(r.ok).toBe(false);
    expect((await docs())[0]!.ewb).toEqual(full);
  });

  it("refuses after dispatch even for the founder", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    await transferRepo.update("tr-seed-5", { status: "dispatched" });
    expect(await saveEwb("tr-seed-5", { distanceKm: 20 }, founder)).toEqual({ ok: false, error: "The e-way bill can only change before dispatch." });
  });

  it("refuses a store user and lets the founder save", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    expect(await saveEwb("tr-seed-5", { distanceKm: 20 }, store)).toEqual({ ok: false, error: "Only the warehouse or the founder can change the e-way bill." });
    expect((await docs())[0]!.ewb).toEqual({});
    expect(await saveEwb("tr-seed-5", { distanceKm: 20 }, founder)).toMatchObject({ ok: true, doc: { ewb: { distanceKm: 20 } } });
  });

  it("an unknown transfer has no invoice", async () => {
    expect(await saveEwb("nope", {}, warehouse)).toEqual({ ok: false, error: "There is no tax invoice for this transfer yet." });
  });

  it("a save fired with the first make, before the doc exists, is refused and leaves one doc", async () => {
    await pick("tr-seed-5");
    const [s, m] = await Promise.all([saveEwb("tr-seed-5", { distanceKm: 20 }, warehouse), makeTransferDoc("tr-seed-5", warehouse)]);
    expect(s).toEqual({ ok: false, error: "There is no tax invoice for this transfer yet." });
    expect(m.ok).toBe(true);
    expect(await docs()).toHaveLength(1);
  });

  it("a make and a save in parallel on a made doc leave one doc with the saved fields", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    const rs = await Promise.all([makeTransferDoc("tr-seed-5", warehouse), saveEwb("tr-seed-5", full, warehouse), makeTransferDoc("tr-seed-5", founder)]);
    expect(rs.every((r) => r.ok)).toBe(true);
    const all = await docs();
    expect(all).toHaveLength(1);
    expect(all[0]!.ewb).toEqual(full);
  });
});

describe("makeTransferDoc refusals", () => {
  it("a picked same-GSTIN transfer is refused and nothing is stored", async () => {
    await pick("tr-seed-4");
    expect(await makeTransferDoc("tr-seed-4", warehouse)).toEqual({ ok: false, error: "TR-000004 stays inside one GSTIN, so it needs no tax invoice." });
    expect(await docs()).toHaveLength(0);
  });

  it("a requested transfer is refused with the pick sentence", async () => {
    expect(await makeTransferDoc("tr-seed-7", founder)).toEqual({ ok: false, error: "Pick TR-000007 first. The tax invoice uses the picked pieces." });
  });

  it("qc and store users are refused; the founder may make it", async () => {
    await pick("tr-seed-5");
    const refusal = { ok: false, error: "Only the warehouse or the founder can make a tax invoice." };
    expect(await makeTransferDoc("tr-seed-5", qc)).toEqual(refusal);
    expect(await makeTransferDoc("tr-seed-5", store)).toEqual(refusal);
    expect(await docs()).toHaveLength(0);
    expect(await makeTransferDoc("tr-seed-5", founder)).toMatchObject({ ok: true, doc: { number: "ST27-000001", madeBy: "Founder user" } });
  });
});
