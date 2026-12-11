// S4.2.4 edges for the transfer batch screens: list, form, detail pick list, cartons, dispatch, roles, routes (plan S4.2.4 AC 1-4; ADR-035 #4).
import type { UserRole } from "@enzi/domain";
import { balances } from "@enzi/domain/stock/ledger";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedUsers from "@/src/data/seed/users.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { AreaGuard } from "@/src/shell/area-guard";
import ListPage from "@/app/(console)/warehouse/transfer-batches/page";
import NewPage from "@/app/(console)/warehouse/transfer-batches/new/page";
import ViewPage from "@/app/(console)/warehouse/transfer-batches/view/page";
import { ledgerRepo } from "../../stock/ledger/data";
import { transferRepo } from "../../stock/transfers/data";
import { pickShortRepo } from "../pick-shorts/data";
import { BatchDetail } from "./batch-detail";
import { BatchForm } from "./batch-form";
import { BatchList } from "./batch-list";
import { confirmBatchPicked, saveCartons, transferBatchRepo, type PickedRow } from "./data";

const nav = vi.hoisted(() => ({ push: vi.fn(), path: "/warehouse/transfer-batches", query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
const sales = vi.hoisted(() => ({ current: [] as { skuId: string; locationId: string; units: number }[] }));
vi.mock("@/src/modules/stock/levels/data", async (orig) => ({ ...(await orig<typeof import("@/src/modules/stock/levels/data")>()), useSales4w: () => sales.current }));

const BH = "loc-bhiwandi";
const WH = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };
const ALL_IDS = ["tr-seed-4", "tr-seed-5", "tr-seed-6", "tr-seed-7", "tr-seed-8"];
const ROLES: UserRole[] = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "auditor"];
const userOf = (role: UserRole) => seedUsers.find((u) => u.role === role)!.id;
const CAN_ACT: UserRole[] = ["founder", "warehouse"];
const SEES_WAREHOUSE: UserRole[] = ["founder", "sourcing", "qc", "warehouse", "auditor"]; // sourcing joined read-only (S4.2.6)

const ledger = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
const transfer = async (id: string) => (await transferRepo.get(id))!;
const makeBatch = (ids: readonly string[] = ALL_IDS, status: "open" | "picked" | "dispatched" = "open") =>
  transferBatchRepo.create({ number: "TB-000001", transferIds: [...ids], dispatchDay: "Fri", status } as never);
const listRows = async (ids: readonly string[]) => combinedPickRows(await Promise.all(ids.map(transfer)), await ledger(), BH, "co-in");
const fullRows = async (ids: readonly string[]): Promise<PickedRow[]> => {
  const r = await listRows(ids);
  return [
    ...r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty })),
    ...r.unfilled.map((u) => ({ skuId: u.skuId, needed: u.qty, picked: 0, reason: "not in stock" })),
  ];
};
async function snapshot() {
  return JSON.stringify({
    ledger: await ledger(),
    transfers: (await transferRepo.list({ pageSize: 1000 })).items,
    shorts: (await pickShortRepo.list({ pageSize: 1000 })).items,
    batches: (await transferBatchRepo.list({ pageSize: 1000 })).items,
  });
}
async function pickedBatch(ids: readonly string[]) {
  const b = await makeBatch(ids);
  const problem = await confirmBatchPicked({ batchId: b.id, rows: await fullRows(ids), sales4w: [], user: WH });
  if (problem) throw new Error(problem);
  return b;
}
const reservedFor = async (id: string) =>
  balances((await ledger()).filter((m) => m.refType === "transfer" && m.refId === id), { state: "reserved" }).reduce((s, r) => s + r.qty, 0);
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
const status = async (id: string) => (await transferBatchRepo.get(id))?.status;

beforeEach(() => {
  localStorage.clear();
  nav.push.mockClear();
  nav.path = "/warehouse/transfer-batches";
  nav.query = "";
  sales.current = [];
});

describe("BatchDetail: typed picked quantities (AC 2)", () => {
  async function openDetail(ids: readonly string[] = ALL_IDS) {
    const b = await makeBatch(ids);
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    await screen.findAllByLabelText(/^Picked /);
    return b;
  }
  const refused = async (value: string, b: { id: string }, needed: number) => {
    const before = await snapshot();
    fireEvent.change(field("pick-0"), { target: { value } });
    const why = document.getElementById("why-0");
    if (why) fireEvent.change(why, { target: { value: "reason" } });
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(`Pick between 0 and ${needed} pieces of`);
    expect(await status(b.id)).toBe("open");
    expect(await snapshot()).toBe(before);
  };

  it("over needed is refused", async () => {
    const b = await openDetail();
    const needed = (await listRows(ALL_IDS)).rows[0]!.qty;
    await refused(String(needed + 1), b, needed);
  });
  it("negative is refused", async () => {
    const b = await openDetail();
    await refused("-1", b, (await listRows(ALL_IDS)).rows[0]!.qty);
  });
  it("fractional is refused", async () => {
    const b = await openDetail();
    await refused("1.5", b, (await listRows(ALL_IDS)).rows[0]!.qty);
  });

  it("a cleared (blank, or 'abc' which a number field reads as blank) Picked field is not confirmed as the full quantity", async () => {
    const b = await openDetail();
    fireEvent.change(field("pick-0"), { target: { value: "" } });
    expect(field("pick-0").value).toBe("");
    confirm();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await status(b.id)).toBe("open");
  });

  it("a short row with a whitespace-only reason is refused; nothing written", async () => {
    const b = await openDetail();
    const before = await snapshot();
    fireEvent.change(field("pick-0"), { target: { value: "0" } });
    fireEvent.change(field("why-0"), { target: { value: "    " } });
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Say why fewer than \d+ pieces of .+ were picked\.$/);
    expect(await status(b.id)).toBe("open");
    expect(await snapshot()).toBe(before);
  });

  it("the Why short field appears only while the row is short, and leaves when it is full again", async () => {
    await openDetail();
    const needed = (await listRows(ALL_IDS)).rows[0]!.qty;
    expect(document.getElementById("why-0")).toBeNull();
    fireEvent.change(field("pick-0"), { target: { value: String(needed - 1) } });
    expect(document.getElementById("why-0")).not.toBeNull();
    fireEvent.change(field("pick-0"), { target: { value: String(needed) } });
    expect(document.getElementById("why-0")).toBeNull();
  });

  it("all rows zero with reasons: refused naming a transfer, nothing written", async () => {
    const b = await openDetail(["tr-seed-5"]);
    const before = await snapshot();
    const n = (await listRows(["tr-seed-5"])).rows.length;
    for (let i = 0; i < n; i++) {
      fireEvent.change(field(`pick-${i}`), { target: { value: "0" } });
      fireEvent.change(field(`why-${i}`), { target: { value: "gone" } });
    }
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("TR-000005: Nothing was picked. Cancel the transfer instead.");
    expect(await status(b.id)).toBe("open");
    expect(await snapshot()).toBe(before);
  });

  it("a triple click on Confirm picked reserves once and records the short once", async () => {
    const b = await openDetail();
    fireEvent.change(field("pick-0"), { target: { value: "0" } });
    fireEvent.change(field("why-0"), { target: { value: "torn" } });
    const btn = screen.getByRole("button", { name: "Confirm picked" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect(await status(b.id)).toBe("picked"));
    await screen.findByRole("button", { name: "Dispatch all" });
    for (const id of ALL_IDS) {
      const t = await transfer(id);
      expect(await reservedFor(id), t.number).toBe(t.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0));
    }
    expect((await pickShortRepo.list()).total).toBe(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("the pick list is in walking (bin-path) order, the same order as the combined rows", async () => {
    await openDetail();
    const rows = (await listRows(ALL_IDS)).rows;
    const shown = rows.map((_, i) => document.querySelector(`label[for="pick-${i}"]`)?.textContent ?? "");
    rows.forEach((r, i) => expect(shown[i]).toContain(`Picked ${r.binId ?? "no bin"} `));
    expect(screen.getAllByLabelText(/^Picked /)).toHaveLength(rows.length);
  });

  it("stock moved after the list was drawn: the ledger sentence is shown and nothing is written", async () => {
    const b = await openDetail(["tr-seed-5"]);
    const row = (await listRows(["tr-seed-5"])).rows.find((r) => r.binId)!;
    const { stateChange } = await import("@enzi/domain/stock/ledger");
    // Hold everything ready in that bin (the bin may hold more than the row needs), so the counted pieces are gone.
    const inBin = balances(await ledger(), { skuId: row.skuId, locationId: BH, binId: row.binId, state: "ready", ownerId: "co-in" })
      .filter((x) => x.binId === row.binId && (x.lotId ?? undefined) === (row.lotId ?? undefined))
      .reduce((s, x) => s + x.qty, 0);
    expect(inBin).toBeGreaterThanOrEqual(row.qty);
    await ledgerRepo.append(stateChange({ skuId: row.skuId, locationId: BH, binId: row.binId, ...(row.lotId ? { lotId: row.lotId } : {}), ownerId: "co-in", at: new Date().toISOString(), by: "QC", refId: "qc-1", from: "ready", to: "held", qty: inBin }));
    const before = await snapshot();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Not enough stock/);
    expect(await status(b.id)).toBe("open");
    expect(await snapshot()).toBe(before);
  });
});

describe("BatchDetail: the no-bin row (stock that is not there)", () => {
  it("shows 'No bin ... (not in stock)', is fixed at 0, asks why, and records a pick short without a bin", async () => {
    const t5 = await transfer("tr-seed-5");
    const big = t5.lines[1]!; // sku-pace-tee-bone-m
    await transferRepo.update("tr-seed-5", { lines: t5.lines.map((l) => (l === big ? { ...l, qty: 100000 } : l)) });
    const b = await makeBatch(["tr-seed-5"]);
    const r = await listRows(["tr-seed-5"]);
    expect(r.unfilled).toHaveLength(1);
    const i = r.rows.length; // the no-bin row comes after the bin rows
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    await screen.findAllByLabelText(/^Picked /);
    expect(screen.getByText(/\(not in stock\)/)).toBeInTheDocument();
    expect(field(`pick-${i}`)).toBeDisabled();
    expect(field(`pick-${i}`).value).toBe("0");
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(`Say why fewer than ${r.unfilled[0]!.qty} pieces of ${big.skuId} were picked.`);
    fireEvent.change(field(`why-${i}`), { target: { value: "never arrived" } });
    confirm();
    await waitFor(async () => expect(await status(b.id)).toBe("picked"));
    const shorts = (await pickShortRepo.list()).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ skuId: big.skuId, qty: r.unfilled[0]!.qty, reason: "never arrived", refType: "transfer-batch", refId: b.id });
    expect(shorts[0]!.binId).toBeUndefined();
  });
});

describe("BatchDetail: the lower 4-week seller loses first, end to end (ADR-035 #4)", () => {
  // TR-000005 (Khan, asked first) and TR-000007 (Jubilee, asked later) both want 6 of this SKU.
  const SKU = "sku-pace-tee-bone-m";
  it("Khan sells less, so Khan's line is cut, with the reason, though it asked first", async () => {
    sales.current = [
      { skuId: SKU, locationId: "loc-store-khan", units: 1 },
      { skuId: SKU, locationId: "loc-store-jubilee", units: 30 },
    ];
    const IDS = ["tr-seed-5", "tr-seed-7"];
    const b = await makeBatch(IDS);
    const rows = (await listRows(IDS)).rows;
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    await screen.findAllByLabelText(/^Picked /);
    let cut = 4;
    rows.forEach((r, i) => {
      if (r.skuId !== SKU || cut === 0) return;
      const take = Math.min(cut, r.qty);
      cut -= take;
      fireEvent.change(field(`pick-${i}`), { target: { value: String(r.qty - take) } });
      fireEvent.change(field(`why-${i}`), { target: { value: "torn" } });
    });
    expect(cut).toBe(0);
    confirm();
    await waitFor(async () => expect(await status(b.id)).toBe("picked"));
    expect((await transfer("tr-seed-5")).lines.find((l) => l.skuId === SKU)).toMatchObject({ pickedQty: 2, shortReason: "torn" });
    expect((await transfer("tr-seed-7")).lines.find((l) => l.skuId === SKU)?.pickedQty).toBe(6);
  });
});

describe("Cartons on the detail screen (AC 3)", () => {
  async function openPicked(ids = ["tr-seed-5"]) {
    const b = await pickedBatch(ids);
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    await screen.findByRole("button", { name: "Dispatch all" });
    return b;
  }

  it("two Add clicks make C1 and C2 (never the same code); the empty C2 is dropped on save", async () => {
    await openPicked();
    fireEvent.click(screen.getByRole("button", { name: "Add carton to TR-000005" }));
    fireEvent.click(screen.getByRole("button", { name: "Add carton to TR-000005" }));
    expect(screen.getByText("TR-000005-C1")).toBeInTheDocument();
    expect(screen.getByText("TR-000005-C2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    await screen.findByRole("link", { name: "Print carton labels" });
    expect((await transfer("tr-seed-5")).cartons?.map((c) => c.code)).toEqual(["TR-000005-C1"]);
    expect(await screen.findByText("Every picked piece is in a carton.")).toBeInTheDocument();
  });

  it("zeroing every quantity of a carton removes it on save; the labels link goes away", async () => {
    await openPicked();
    fireEvent.click(screen.getByRole("button", { name: "Add carton to TR-000005" }));
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    await screen.findByRole("link", { name: "Print carton labels" });
    for (const input of screen.getAllByLabelText(/^TR-000005-C1 · /)) fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    await waitFor(async () => expect((await transfer("tr-seed-5")).cartons).toEqual([]));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Print carton labels" })).not.toBeInTheDocument());
  });

  it("over packing typed in a carton is refused with the sentence; nothing saved", async () => {
    await openPicked();
    fireEvent.click(screen.getByRole("button", { name: "Add carton to TR-000005" }));
    const first = screen.getAllByLabelText(/^TR-000005-C1 · /)[0]!;
    fireEvent.change(first, { target: { value: String(Number((first as HTMLInputElement).value) + 1) } });
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^The cartons hold more .+ than the \d+ that were picked\.$/);
    expect((await transfer("tr-seed-5")).cartons).toBeUndefined();
  });

  it("under packing saves, shows what is not in a carton, and Dispatch all is refused naming the transfer", async () => {
    const b = await openPicked();
    fireEvent.click(screen.getByRole("button", { name: "Add carton to TR-000005" }));
    const first = screen.getAllByLabelText(/^TR-000005-C1 · /)[0]!;
    fireEvent.change(first, { target: { value: String(Number((first as HTMLInputElement).value) - 1) } });
    fireEvent.click(screen.getByRole("button", { name: "Save cartons for TR-000005" }));
    await screen.findByRole("link", { name: "Print carton labels" });
    expect(screen.getByText(/1 not in a carton/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dispatch all" }));
    expect(await screen.findByText(/^TR-000005: Put every picked piece of .+ into a carton before dispatch\.$/)).toBeInTheDocument();
    expect(await status(b.id)).toBe("picked");
  });

  it("a triple click on Dispatch all dispatches once; after it, cartons are read-only", async () => {
    const IDS = ["tr-seed-5", "tr-seed-7"];
    const b = await pickedBatch(IDS);
    for (const id of IDS) {
      const t = await transfer(id);
      await saveCartons(id, [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => l.pickedQty! > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }]);
    }
    const before = (await ledger()).length;
    renderAs(<BatchDetail id={b.id} />, "usr-rajesh");
    const btn = await screen.findByRole("button", { name: "Dispatch all" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect(await status(b.id)).toBe("dispatched"));
    const moved = (await ledger()).length - before;
    for (const id of IDS) expect((await transfer(id)).status).toBe("dispatched");
    // One out per reserved bin row and one in per line: dispatching twice would double it.
    const perTransfer = await Promise.all(IDS.map(async (id) => (await ledger()).filter((m) => m.refId === id && m.kind === "transfer-in").length));
    expect(perTransfer.reduce((s, n) => s + n, 0)).toBe((await Promise.all(IDS.map(transfer))).reduce((s, t) => s + t.lines.filter((l) => l.pickedQty! > 0).length, 0));
    expect(moved).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Dispatch all" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /^Save cartons for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Add carton to/ })).not.toBeInTheDocument();
    for (const input of screen.getAllByLabelText(/-C1 · /)) expect(input).toBeDisabled();
    expect(screen.getAllByRole("link", { name: "Print carton labels" })).toHaveLength(2);
  });
});

describe("roles", () => {
  for (const role of ROLES) {
    const acts = CAN_ACT.includes(role);
    it(`${role}: list ${acts ? "offers" : "hides"} New batch`, async () => {
      renderAs(<BatchList />, userOf(role));
      await screen.findByText("Transfer batches");
      if (acts) expect(screen.getByRole("link", { name: "New batch" })).toBeInTheDocument();
      else expect(screen.queryByRole("link", { name: "New batch" })).not.toBeInTheDocument();
    });

    it(`${role}: form is ${acts ? "usable" : "read-only"}`, async () => {
      renderAs(<BatchForm />, userOf(role));
      if (acts) expect(await screen.findByRole("button", { name: "Create batch" })).toBeInTheDocument();
      else {
        expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Create batch" })).not.toBeInTheDocument();
      }
    });

    it(`${role}: open batch detail ${acts ? "can confirm" : "is read-only"}`, async () => {
      const b = await makeBatch(["tr-seed-5"]);
      renderAs(<BatchDetail id={b.id} />, userOf(role));
      const inputs = await screen.findAllByLabelText(/^Picked /);
      if (acts) {
        expect(screen.getByRole("button", { name: "Confirm picked" })).toBeInTheDocument();
        for (const i of inputs) expect(i).toBeEnabled();
      } else {
        expect(screen.queryByRole("button", { name: "Confirm picked" })).not.toBeInTheDocument();
        for (const i of inputs) expect(i).toBeDisabled();
      }
    });
  }

  for (const role of ["store", "auditor", "qc"] as UserRole[]) {
    it(`${role}: a picked batch with cartons shows them read-only, with the labels link and no Dispatch all`, async () => {
      const b = await pickedBatch(["tr-seed-5"]);
      const t = await transfer("tr-seed-5");
      await saveCartons(t.id, [{ code: "TR-000005-C1", lines: t.lines.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }]);
      renderAs(<BatchDetail id={b.id} />, userOf(role));
      expect(await screen.findByText("TR-000005-C1")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Dispatch all" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Add carton to/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Save cartons for/ })).not.toBeInTheDocument();
      for (const input of screen.getAllByLabelText(/^TR-000005-C1 · /)) expect(input).toBeDisabled();
      expect(screen.getByRole("link", { name: "Print carton labels" })).toHaveAttribute("href", "/warehouse/labels/print?cartons=tr-seed-5");
    });
  }

  for (const path of ["/warehouse/transfer-batches", "/warehouse/transfer-batches/new", "/warehouse/transfer-batches/view"]) {
    for (const role of ROLES) {
      const sees = SEES_WAREHOUSE.includes(role);
      it(`${role} at ${path}: ${sees ? "the page" : "the access page"}`, () => {
        nav.path = path;
        localStorage.setItem(SESSION_KEY, userOf(role));
        render(
          <AreaGuard>
            <p>the page</p>
          </AreaGuard>,
          { wrapper: AppProviders },
        );
        if (sees) expect(screen.getByText("the page")).toBeInTheDocument();
        else {
          expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
          expect(screen.queryByText("the page")).not.toBeInTheDocument();
        }
      });
    }
  }
});

describe("BatchList chips", () => {
  it("All / Open / Picked / Dispatched each show only their batches; newest number first", async () => {
    await transferBatchRepo.create({ number: "TB-000001", transferIds: ["tr-seed-5"], dispatchDay: "Tue", status: "open" } as never);
    await transferBatchRepo.create({ number: "TB-000002", transferIds: ["tr-seed-6"], dispatchDay: "Fri", status: "picked" } as never);
    await transferBatchRepo.create({ number: "TB-000003", transferIds: ["tr-seed-7"], dispatchDay: "Tue", status: "dispatched" } as never);
    renderAs(<BatchList />, "usr-rajesh");
    await screen.findByRole("link", { name: "TB-000001" });
    const shown = () => screen.queryAllByRole("link", { name: /^TB-/ }).map((a) => a.textContent);
    expect(shown()).toEqual(["TB-000003", "TB-000002", "TB-000001"]);
    for (const [chip, want] of [["Open", ["TB-000001"]], ["Picked", ["TB-000002"]], ["Dispatched", ["TB-000003"]], ["All", ["TB-000003", "TB-000002", "TB-000001"]]] as const) {
      fireEvent.click(screen.getByRole("radio", { name: chip }));
      await waitFor(() => expect(shown()).toEqual(want));
    }
  });

  it("with no batches the list is empty, not broken", async () => {
    renderAs(<BatchList />, "usr-rajesh");
    expect(await screen.findByText("0 of 0 batches")).toBeInTheDocument();
  });
});

describe("BatchForm (AC 1)", () => {
  const TZ = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    if (TZ === undefined) delete process.env.TZ;
    else process.env.TZ = TZ;
  });

  it("at 00:30 IST on Saturday the local date is Saturday, so the next dispatch is Tue (not Fri the UTC day)", async () => {
    process.env.TZ = "Asia/Kolkata";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T19:00:00.000Z")); // 2026-12-12 00:30 IST, a Saturday
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findByText("Next dispatch: Tue 2026-12-15 (demo)")).toBeInTheDocument();
  });

  it("at 23:30 IST on Friday the next dispatch is that Friday", async () => {
    process.env.TZ = "Asia/Kolkata";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T18:00:00.000Z")); // 2026-12-11 23:30 IST, a Friday
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findByText("Next dispatch: Fri 2026-12-11 (demo)")).toBeInTheDocument();
  });

  it("the batch takes the shown dispatch day", async () => {
    process.env.TZ = "Asia/Kolkata";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T06:00:00.000Z")); // a Tuesday
    renderAs(<BatchForm />, "usr-rajesh");
    await screen.findByText("Next dispatch: Tue 2026-12-15 (demo)");
    fireEvent.click(screen.getByRole("button", { name: "Create batch" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect((await transferBatchRepo.list()).items[0]).toMatchObject({ dispatchDay: "Tue" });
  });

  it("preselects the 5 requested Bhiwandi transfers in number order, TR-000004 first", async () => {
    renderAs(<BatchForm />, "usr-rajesh");
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")!.querySelector(".font-mono")!.textContent)).toEqual(["TR-000004", "TR-000005", "TR-000006", "TR-000007", "TR-000008"]);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
  });

  it("leaves out a requested transfer that does not leave Bhiwandi, and ones not requested", async () => {
    await transferRepo.update("tr-seed-6", { fromLocationId: "loc-store-khan" });
    await transferRepo.update("tr-seed-7", { status: "cancelled" });
    renderAs(<BatchForm />, "usr-rajesh");
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    const box = (await screen.findAllByRole("checkbox"))[0]!.closest("div")!;
    expect(within(box).queryByText("TR-000006")).not.toBeInTheDocument();
    expect(within(box).queryByText("TR-000007")).not.toBeInTheDocument();
  });

  it("transfers of a dispatched (not open) batch that are somehow still requested are offered again", async () => {
    await makeBatch(["tr-seed-5"], "dispatched");
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findAllByRole("checkbox")).toHaveLength(5);
  });

  it("every transfer unticked: Create batch shows the refusal and makes nothing", async () => {
    renderAs(<BatchForm />, "usr-rajesh");
    for (const b of await screen.findAllByRole("checkbox")) fireEvent.click(b);
    fireEvent.click(screen.getByRole("button", { name: "Create batch" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect((await transferBatchRepo.list()).total).toBe(0);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("no requested transfer left: an empty state and a disabled Create batch", async () => {
    await makeBatch(ALL_IDS);
    renderAs(<BatchForm />, "usr-rajesh");
    expect(await screen.findByText("No requested transfer is waiting.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create batch" })).toBeDisabled();
  });

  it("a double click on Create batch makes one batch", async () => {
    renderAs(<BatchForm />, "usr-rajesh");
    await screen.findAllByRole("checkbox");
    const btn = screen.getByRole("button", { name: "Create batch" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    await act(async () => {});
    expect((await transferBatchRepo.list()).total).toBe(1);
  });
});

describe("route files", () => {
  it("/warehouse/transfer-batches renders the list", async () => {
    renderAs(<ListPage />, "usr-rajesh");
    expect(await screen.findByText("Transfer batches")).toBeInTheDocument();
  });
  it("/warehouse/transfer-batches/new renders the form", async () => {
    renderAs(<NewPage />, "usr-rajesh");
    expect(await screen.findByText(/^Next dispatch: (Tue|Fri) \d{4}-\d\d-\d\d \(demo\)$/)).toBeInTheDocument();
  });
  it("/warehouse/transfer-batches/view?id= renders the batch; no id gives the empty state; an unknown id says so", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    nav.query = `id=${b.id}`;
    const { unmount } = renderAs(<ViewPage />, "usr-rajesh");
    expect(await screen.findByRole("heading", { name: "TB-000001" })).toBeInTheDocument();
    unmount();
    nav.query = "";
    const second = renderAs(<ViewPage />, "usr-rajesh");
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
    second.unmount();
    nav.query = "id=tb-missing";
    renderAs(<ViewPage />, "usr-rajesh");
    expect(await screen.findByText("We could not find this batch.")).toBeInTheDocument();
  });
});
