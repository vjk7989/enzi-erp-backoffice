import type { Actor } from "@enzi/domain/procurement/requisition";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { transferRepo } from "../../stock/transfers/data";
import { loadDocContext, makeTransferDoc, prepareDispatchDocs, saveEwb, transferDocHref, transferDocRepo } from "./data";

const warehouse: Actor = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" };
const qc: Actor = { id: "usr-meera", name: "Meera Iyer", role: "qc" };
const ALL = { pageSize: 1000 };
const docs = async () => (await transferDocRepo.list(ALL)).items;

/** Picks a seeded transfer in full. */
async function pick(id: string, lines?: { skuId: string; qty: number }[]) {
  const t = (await transferRepo.get(id))!;
  const l = lines ?? t.lines;
  await transferRepo.update(id, { status: "picked", lines: l.map((x) => ({ skuId: x.skuId, qty: x.qty, pickedQty: x.qty })) });
}
/** TR-000006 turned into the e2e transfer: Flex Jogger charcoal S x 50, worth 58,800. */
const big = () => pick("tr-seed-6", [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50 }]);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
});

describe("makeTransferDoc", () => {
  it("stores ST27-000001 for a picked TR-000005; a second call returns the same document", async () => {
    await pick("tr-seed-5");
    const a = await makeTransferDoc("tr-seed-5", warehouse);
    if (!a.ok) throw new Error(a.error);
    expect(a.doc).toMatchObject({ number: "ST27-000001", transferNumber: "TR-000005", date: "2026-12-20", total: 23814, madeBy: "Rajesh Patil" });
    const b = await makeTransferDoc("tr-seed-5", warehouse);
    if (!b.ok) throw new Error(b.error);
    expect(b.doc.id).toBe(a.doc.id);
    expect(await docs()).toHaveLength(1);
  });

  it("three calls in parallel store one document", async () => {
    await pick("tr-seed-5");
    const rs = await Promise.all([1, 2, 3].map(() => makeTransferDoc("tr-seed-5", warehouse)));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(await docs()).toHaveLength(1);
  });

  it("numbers run on per sending GSTIN", async () => {
    await pick("tr-seed-5");
    await pick("tr-seed-6");
    const a = await makeTransferDoc("tr-seed-5", warehouse);
    const b = await makeTransferDoc("tr-seed-6", warehouse);
    expect([a, b].map((r) => (r.ok ? r.doc.number : r.error))).toEqual(["ST27-000001", "ST27-000002"]);
  });

  it("refuses a requested transfer, an unknown one and a user without transfer.dispatch, and stores nothing", async () => {
    expect(await makeTransferDoc("tr-seed-5", warehouse)).toEqual({ ok: false, error: "Pick TR-000005 first. The tax invoice uses the picked pieces." });
    expect(await makeTransferDoc("nope", warehouse)).toEqual({ ok: false, error: "We can't find that transfer." });
    await pick("tr-seed-5");
    expect(await makeTransferDoc("tr-seed-5", qc)).toEqual({ ok: false, error: "Only the warehouse or the founder can make a tax invoice." });
    expect(await docs()).toHaveLength(0);
  });
});

describe("saveEwb", () => {
  it("normalises and stores the fields", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    const r = await saveEwb("tr-seed-5", { vehicleNo: "mh 04-ab 1234", distanceKm: "1400", ewbNo: "1234 5678 9012", transporter: " Swift " }, warehouse);
    if (!r.ok) throw new Error(r.error);
    expect(r.doc.ewb).toEqual({ vehicleNo: "MH04AB1234", distanceKm: 1400, ewbNo: "123456789012", transporter: "Swift" });
    expect((await docs())[0]!.ewb.vehicleNo).toBe("MH04AB1234");
  });

  it("gives the R6 refusals and keeps what was stored", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    expect(await saveEwb("tr-seed-5", { vehicleNo: "12" }, warehouse)).toEqual({ ok: false, error: "Enter the vehicle number like MH04AB1234." });
    expect(await saveEwb("tr-seed-5", { distanceKm: 0 }, warehouse)).toEqual({ ok: false, error: "Enter the distance in whole km, from 1 to 4000." });
    expect(await saveEwb("tr-seed-5", { ewbNo: "123" }, warehouse)).toEqual({ ok: false, error: "The e-way bill number has 12 digits." });
    expect((await docs())[0]!.ewb).toEqual({});
  });

  it("refuses after dispatch and for a user without transfer.dispatch", async () => {
    await pick("tr-seed-5");
    await makeTransferDoc("tr-seed-5", warehouse);
    expect(await saveEwb("tr-seed-5", { distanceKm: 20 }, qc)).toEqual({ ok: false, error: "Only the warehouse or the founder can change the e-way bill." });
    await transferRepo.update("tr-seed-5", { status: "dispatched" });
    expect(await saveEwb("tr-seed-5", { distanceKm: 20 }, warehouse)).toEqual({ ok: false, error: "The e-way bill can only change before dispatch." });
  });

  it("says so when there is no invoice yet", async () => {
    await pick("tr-seed-5");
    expect(await saveEwb("tr-seed-5", {}, warehouse)).toEqual({ ok: false, error: "There is no tax invoice for this transfer yet." });
  });
});

describe("prepareDispatchDocs", () => {
  const ok = async (ids: string[]) => {
    const r = await prepareDispatchDocs(ids, "Rajesh Patil");
    if ("error" in r) throw new Error(r.error);
    return r;
  };

  it("TR-000004 (same GSTIN, requested): a commit that writes nothing", async () => {
    await pick("tr-seed-4");
    await (await ok(["tr-seed-4"])).commit();
    expect(await docs()).toHaveLength(0);
  });

  it("a picked TR-000005: prepare writes nothing, commit stores ST27-000001", async () => {
    await pick("tr-seed-5");
    const r = await ok(["tr-seed-5"]);
    expect(await docs()).toHaveLength(0);
    await r.commit();
    expect((await docs()).map((d) => d.number)).toEqual(["ST27-000001"]);
    await r.commit(); // committing again makes nothing more
    expect(await docs()).toHaveLength(1);
  });

  it("the 50-piece transfer is refused with the R7 sentence and nothing is stored", async () => {
    await big();
    expect(await prepareDispatchDocs(["tr-seed-6"])).toEqual({
      error: "TR-000006 is worth ₹58,800, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.",
    });
    expect(await docs()).toHaveLength(0);
  });

  it("one refused transfer stops the whole batch: the small one is not made either", async () => {
    await pick("tr-seed-5");
    await big();
    const r = await prepareDispatchDocs(["tr-seed-5", "tr-seed-6"]);
    expect("error" in r).toBe(true);
    expect(await docs()).toHaveLength(0);
  });

  it("a made big invoice asks for the missing e-way bill fields, then passes when they are in", async () => {
    await big();
    await makeTransferDoc("tr-seed-6", warehouse);
    expect(await prepareDispatchDocs(["tr-seed-6"])).toEqual({
      error: "Enter the vehicle number, distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.",
    });
    await saveEwb("tr-seed-6", { vehicleNo: "MH04AB1234", distanceKm: 20, ewbNo: "123456789012" }, warehouse);
    expect("commit" in (await prepareDispatchDocs(["tr-seed-6"]))).toBe(true);
  });

  it("a requested transfer is skipped, and so is an unknown id", async () => {
    const r = await ok(["tr-seed-5", "nope"]);
    await r.commit();
    expect(await docs()).toHaveLength(0);
  });

  it("a document made in between is not made twice", async () => {
    await pick("tr-seed-5");
    const r = await ok(["tr-seed-5"]);
    await makeTransferDoc("tr-seed-5", warehouse);
    await r.commit();
    expect(await docs()).toHaveLength(1);
  });
});

describe("context and href", () => {
  it("loads the registrations, styles and tax master along with the transfers", async () => {
    const c = await loadDocContext();
    expect(c.transfers.length).toBeGreaterThan(0);
    expect(c.registrations.map((r) => r.stateCode).sort()).toEqual(["07", "27", "29", "36"]);
    expect(c.hsn.some((h) => h.code === "6109")).toBe(true);
    expect(c.docs).toEqual([]);
  });
  it("the page address carries the transfer id", () => expect(transferDocHref("tr-seed-5")).toBe("/warehouse/transfer-docs/view?id=tr-seed-5"));
});
