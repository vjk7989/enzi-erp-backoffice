// E34.7 edges on screen: fabric issued by roll with the app's own issue flow, brought back with the app's own ledger (rules R11-R13, ADR-253, ADR-258).
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { rollDecision } from "@enzi/domain/stock/roll";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import users from "@/src/data/seed/users.json";

import { materialRepo } from "../../buying/materials/data";
import { issueToFactory, poRepo } from "../../buying/purchase-orders/data";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { receiptRepo } from "../../buying/receipts/data";
import { valuation } from "../../money/landed-costs/data";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { ledgerRepo } from "../../stock/ledger/data";
import { RollsPage } from "../../stock/rolls/rolls-page";
import { LeftoversPage } from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 40_000 });

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const MAT = "mat-jer-ember"; // kg; the seed has 60 at Kavya, held by PO-IN-000224
const JERSEY = "Single jersey 180 gsm · Ember";
const WO = "po-in-000222"; // sent, may take 277.2 of it
const WO2 = "po-in-000224"; // may take 55.5 more
const ROLL = "GRN-000020-01";
const T = "2026-12-18T10:00:00.000Z";
const qc = { role: "qc" as const, name: "Test" };
const rajesh = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };

const ledger = async () => (await ledgerRepo.list(ALL)).items;
const returns = async () => (await ledger()).filter((m) => m.refType === "leftover-return").map((m) => [m.locationId, m.lotId, m.state, m.ownerId, m.qty]);
const issue = (poId: string, qty: number, from = "loc-bhiwandi", at = T) =>
  issueToFactory({ poId, lines: [{ materialId: MAT, qty, lotId: ROLL }], fromLocationId: from, factoryLocationId: "loc-kavya", user: rajesh, at, note: "" });

/** One passed 60 kg roll at Bhiwandi, `out` of it issued to PO-IN-000222, which is then closed. */
async function plant(out: number) {
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: "po-in-000218", locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [],
    lines: [{ poLineId: "po-in-000218-l1", materialId: MAT, uom: "kg", qty: 60, qc: "awaiting-inspection", rolls: [{ qty: 60, dyeLot: "DL-1" }] }],
  } as never);
  await ledgerRepo.append(receiptMovements(receipt, "co-in", (await materialRepo.list(ALL)).items as never, "Test", "2026-12-18T09:00:00.000Z"));
  await ledgerRepo.append(rollDecision({ code: ROLL, materialId: MAT, receiptId: receipt.id, locationId: "loc-bhiwandi" }, "ready", qc, "2026-12-18T09:30:00.000Z", await ledger()));
  await issue(WO, out);
  await poRepo.update(WO, { status: "closed" });
}

const table = async () => {
  const t = await screen.findByRole("table", { name: "Leftover at factories" });
  await waitFor(() => expect(within(t).getAllByText("Kavya Apparels Tiruppur").length).toBeGreaterThan(0));
  return t;
};
const cells = (t: HTMLElement) => within(t).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent!.trim()));
const openDialog = async () => {
  fireEvent.click(await within(await table()).findByRole("button", { name: `Bring back ${JERSEY} roll ${ROLL} from Kavya Apparels Tiruppur` }));
  return screen.findByRole("dialog");
};
const type = (d: HTMLElement, v: string) => fireEvent.change(within(d).getByLabelText("Quantity (kg)"), { target: { value: v } });
const openPlaces = (d: HTMLElement) => {
  fireEvent.click(within(d).getByRole("combobox", { name: "Back to" }));
  return screen.queryAllByRole("option").map((o) => o.textContent);
};
const pick = (d: HTMLElement, name: string) => {
  openPlaces(d);
  fireEvent.click(screen.getByRole("option", { name }));
};
const save = (d: HTMLElement) => within(d).getByRole("button", { name: "Bring back" });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
});

describe("Leftover at factories, on screen", () => {
  it("a roll issued in part: the hint names the place, only it is offered, and the roll shows its length there and can be issued again", async () => {
    await plant(50);
    renderAs(<LeftoversPage />, "usr-aditi");
    const d = await openDialog();
    expect(within(d).getByText("The rest of this roll is at Bhiwandi warehouse, so it goes back there.")).toBeInTheDocument();
    expect(openPlaces(d)).toEqual(["Bhiwandi warehouse"]);
    fireEvent.click(screen.getByRole("option", { name: "Bhiwandi warehouse" }));
    type(d, "8.5");
    fireEvent.click(save(d));
    await closed();
    expect(await returns()).toEqual([["loc-kavya", ROLL, "ready", "co-in", -8.5], ["loc-bhiwandi", ROLL, "ready", "co-in", 8.5]]);
    cleanup();
    renderAs(<RollsPage />, "usr-meera");
    const row = (await screen.findByRole("link", { name: ROLL })).closest("tr")!;
    expect(row).toHaveTextContent("18.5 kg");
    expect(row).toHaveTextContent("Bhiwandi warehouse");
    await expect(issue(WO2, 18.501)).rejects.toThrow(`Roll ${ROLL} has 18.5 kg left; issue at most that.`);
    await issue(WO2, 18.5);
  });

  it("a roll issued in full: no hint, any place of ours in India; it is then at that store and is issued from there", async () => {
    await plant(60);
    renderAs(<LeftoversPage />, "usr-aditi");
    const d = await openDialog();
    expect(within(d).queryByText(/The rest of this roll/)).toBeNull();
    expect(openPlaces(d)).toEqual(["ENZI head office Mumbai", "Bhiwandi warehouse", "Mumbai Bandra store", "Delhi Khan Market store", "Bengaluru Indiranagar store", "Hyderabad Jubilee Hills store"]);
    fireEvent.click(screen.getByRole("option", { name: "Mumbai Bandra store" }));
    type(d, "25");
    fireEvent.click(save(d));
    await closed();
    cleanup();
    renderAs(<RollsPage />, "usr-meera");
    const row = (await screen.findByRole("link", { name: ROLL })).closest("tr")!;
    expect(row).toHaveTextContent("25 kg");
    expect(row).toHaveTextContent("Mumbai Bandra store");
    await expect(issue(WO2, 25)).rejects.toThrow(/Not enough stock/); // no longer at Bhiwandi
    await issue(WO2, 25, "loc-store-bandra");
  });

  it("a second tab took part of it, then all: the first is refused with what is there now, and moves nothing", async () => {
    await plant(60);
    renderAs(<LeftoversPage />, "usr-aditi");
    const d = await openDialog();
    pick(d, "Bhiwandi warehouse");
    const other = (qty: number): NewMovement[] =>
      [["loc-kavya", -qty, "transfer-out"], ["loc-bhiwandi", qty, "transfer-in"]].map(([locationId, q, kind]) => ({ at: T, skuId: MAT, lotId: ROLL, locationId, ownerId: "co-in", state: "ready", qty: q, kind, refType: "leftover-return", refId: "sup-kavya", by: "Tab 2" }) as NewMovement);
    await ledgerRepo.append(other(40));
    fireEvent.click(save(d)); // still says 60
    expect(await within(d).findByText("Only 20 kg is there.")).toBeInTheDocument();
    await ledgerRepo.append(other(20));
    type(d, "20");
    fireEvent.click(save(d));
    expect(await within(d).findByText("That material is no longer at the factory.")).toBeInTheDocument();
    expect((await returns()).filter(([, , , , qty]) => Number(qty) > 0).map((r) => r[4])).toEqual([40, 20]);
  });

  it("an order takes the roll again while the dialog is open: the refusal names it", async () => {
    await plant(50);
    renderAs(<LeftoversPage />, "usr-aditi");
    const d = await openDialog();
    pick(d, "Bhiwandi warehouse");
    await issue(WO2, 10);
    await poRepo.update(WO, { status: "in-production" });
    fireEvent.click(save(d));
    expect(await within(d).findByText("Only 0 kg is free; the rest is for PO-IN-000222, PO-IN-000224.")).toBeInTheDocument();
    expect(await returns()).toEqual([]);
  });

  it("an empty, wrong or zero quantity and no place are refused in the dialog; two quick clicks after that move it once", async () => {
    await plant(60);
    renderAs(<LeftoversPage />, "usr-sujith");
    const d = await openDialog();
    fireEvent.click(save(d));
    expect(await within(d).findByText("Choose our own warehouse, store or office in the factory's country.")).toBeInTheDocument();
    pick(d, "Bhiwandi warehouse");
    for (const bad of ["", "abc", "0", "-5"]) {
      type(d, bad);
      expect(within(d).queryByText("Enter a quantity above zero.")).toBeNull();
      fireEvent.click(save(d));
      expect(await within(d).findByText("Enter a quantity above zero."), bad).toBeInTheDocument();
      await waitFor(() => expect(save(d)).toBeEnabled());
    }
    expect(await returns()).toEqual([]);
    type(d, "30");
    fireEvent.click(save(d));
    fireEvent.click(save(d));
    await closed();
    expect((await returns()).map((r) => r[4])).toEqual([-30, 30]);
  });

  it("the stock value, the average and every journal to post stay the same (AC 4)", async () => {
    await plant(60);
    const books = async () => {
      const data = await loadPostingData();
      const v = valuation({ ...data, landedCosts: data.landedCosts ?? [] }, "co-in", "2027-12-31");
      if (!v.ok) throw new Error(v.error);
      return { value: v.patch, pending: pendingPostings(data) };
    };
    const before = await books();
    expect(before.value.rows.find((r) => r.skuId === MAT)?.valueMinor).toBeGreaterThan(0);
    renderAs(<LeftoversPage />, "usr-aditi");
    const d = await openDialog();
    pick(d, "Mumbai Bandra store");
    fireEvent.click(save(d));
    await closed();
    expect(await returns()).toHaveLength(2);
    expect(await books()).toEqual(before);
  });

  it.each(users.map((u) => [u.role, u.id] as const))("%s sees the list; only sourcing and the founder can bring back", async (role, id) => {
    await plant(60);
    renderAs(<LeftoversPage />, id);
    const t = await table();
    expect(cells(t).some((c) => c.includes(ROLL))).toBe(true);
    const may = ["sourcing", "founder"].includes(role);
    // a button on each row with something free, none on a held one
    for (const tr of within(t).getAllByRole("row").slice(1)) {
      const free = within(tr).getAllByRole("cell")[6]!.textContent!;
      expect(within(tr).queryAllByRole("button", { name: /^Bring back/ }), tr.textContent!).toHaveLength(may && !free.startsWith("0 ") ? 1 : 0);
    }
  });

  it("the filters narrow the table, and the file has the rows on screen", async () => {
    const create = vi.fn<(b: Blob) => string>(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await plant(60);
    await ledgerRepo.append([{ at: T, skuId: MAT, locationId: "loc-lanka", ownerId: "co-in", state: "ready", qty: 1234.5, kind: "opening", refId: "o", by: "a" }]);
    renderAs(<LeftoversPage />, "usr-farah");
    const all = cells(await table());
    const choose = (label: string, name: string) => {
      fireEvent.click(screen.getByRole("combobox", { name: label }));
      fireEvent.click(screen.getByRole("option", { name }));
    };
    const file = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
      const text = await new Promise<string>((done) => {
        const r = new FileReader();
        r.onload = () => done(String(r.result));
        r.readAsText(create.mock.calls.at(-1)![0]);
      });
      const [head, ...rows] = text.replace(/^\uFEFF/, "").split("\r\n");
      expect(head).toBe("Factory,Material,Roll,Unit,There,Held,Held for,Free");
      const shown = (n: string, unit: string) => `${Number(n).toLocaleString("en-US")} ${unit}`;
      return rows.map((r) => [...r.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map((c) => c[1] ?? c[2]!)).map(([f, m, roll, unit, there, held, by, free]) => [f, m, roll || "Loose", shown(there!, unit!), shown(held!, unit!), by || "—", shown(free!, unit!)]);
    };
    expect(await file()).toEqual(all);
    choose("Material", JERSEY);
    await waitFor(async () => expect(cells(await table())).toHaveLength(3));
    expect(cells(await table())).toEqual(all.filter((r) => r[1] === JERSEY));
    choose("Factory", "Lanka Knit Works Colombo");
    await waitFor(() => expect(cells(screen.getByRole("table", { name: "Leftover at factories" }))).toHaveLength(1));
    const one = cells(screen.getByRole("table", { name: "Leftover at factories" }));
    expect(one[0]).toEqual(["Lanka Knit Works Colombo", JERSEY, "Loose", "1,234.5 kg", "0 kg", "—", "1,234.5 kg"]);
    expect(await file()).toEqual(one);
  });
});
