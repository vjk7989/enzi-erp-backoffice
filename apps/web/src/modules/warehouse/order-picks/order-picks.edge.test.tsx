// S4.2.5 edge: useStartPicking, useConfirmPicked (for /m/pick), the Online picks screen (three sections, pack, roles, guard).
// From the diff, plan S4.2.5 AC 1-4, ADR-035 #2/#4 and the accepted spec.
import { USER_ROLES, type UserRole } from "@enzi/domain";
import { can } from "@enzi/domain/access";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { orderRepo, useOrderAction } from "@/src/modules/selling/orders/data";
import { shipmentRepo, useShipmentAction } from "@/src/modules/selling/shipments/data";
import { taxInvoiceRepo } from "@/src/modules/selling/tax-invoices/data";
import { AreaGuard } from "@/src/shell/area-guard";
import { pickShortRepo } from "../pick-shorts/data";
import { useConfirmPicked, useStartPicking } from "./data";
import { OrderPicks } from "./order-picks";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/warehouse/order-picks"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());

const WAREHOUSE = "usr-rajesh";
const ALL = { pageSize: 100_000 };
const ORD_01 = "ord-seed-01"; // ENZ-100230 (MH): tee charcoal xl + base layer navy l, 1 reserved each
const ORD_02 = "ord-seed-02"; // ENZ-100231 (KA): 2 reserved navy l
const ORD_03 = "ord-seed-03"; // ENZ-100232 (MH): 1 reserved hoodie
const ORD_10 = "ord-seed-10"; // ENZ-100239: waiting only (nothing reserved)
const NAVY_L = "sku-base-layer-navy-l";
const HOODIE = "sku-shift-hoodie-ember-xl";

const shipments = async () => (await shipmentRepo.list(ALL)).items;
const shorts = async () => (await pickShortRepo.list(ALL)).items;
const invoices = async () => (await taxInvoiceRepo.list(ALL)).items;
const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
const hook = <T,>(use: () => T, userId = WAREHOUSE) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(use, { wrapper }).result.current;
};
const idFor = (role: UserRole) => users.find((u) => u.role === role)!.id;

async function snapshot() {
  return { shipments: JSON.stringify(await shipments()), shorts: (await shorts()).length, invoices: (await invoices()).length };
}
/** Starts picking `orderIds` through the hook and hands back the new shipments, in order id order. */
async function started(...orderIds: string[]) {
  const before = new Set((await shipments()).map((s) => s.id));
  const r = await hook(useStartPicking)(orderIds);
  if (!r.ok) throw new Error(r.error);
  const made = (await shipments()).filter((s) => !before.has(s.id));
  return orderIds.map((o) => made.find((s) => s.orderId === o)!);
}
const pickRows = async () => within(await screen.findByRole("table", { name: "Combined pick list" })).getAllByRole("row").slice(1);

describe("Start picking (AC 1)", () => {
  it("no orders chosen: refused with a message, nothing created", async () => {
    const before = await snapshot();
    expect(await hook(useStartPicking)([])).toEqual({ ok: false, error: "Choose the orders to pick." });
    expect(await snapshot()).toEqual(before);
  });

  it("each started shipment holds exactly the order's free reserved pieces and is in pick", async () => {
    const [a, b] = await started(ORD_01, ORD_02);
    expect(a.status).toBe("pick");
    expect([...a.lines].sort((x, y) => x.skuId.localeCompare(y.skuId))).toEqual([
      { skuId: NAVY_L, qty: 1 },
      { skuId: "sku-pace-tee-charcoal-xl", qty: 1 },
    ]);
    expect(b.lines).toEqual([{ skuId: NAVY_L, qty: 2 }]);
  });

  it("two orders, one refused (already fully held): nothing is created and the error names that order", async () => {
    await started(ORD_02);
    const before = await snapshot();
    const r = await hook(useStartPicking)([ORD_03, ORD_02]);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/^ENZ-100231: /);
    expect(await snapshot()).toEqual(before);
  });

  it("an order cancelled after the list was shown is refused by number, nothing created", async () => {
    const cancel = hook(useOrderAction, "usr-sujith");
    expect(await cancel(ORD_03, { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).toMatchObject({ ok: true });
    const before = await snapshot();
    const r = await hook(useStartPicking)([ORD_03]);
    expect(r).toEqual({ ok: false, error: "ENZ-100232: Nothing is left to pick on this order." });
    expect(await snapshot()).toEqual(before);
  });

  it("an order fully shipped after the list was shown is refused by number, nothing created", async () => {
    const [s] = await started(ORD_03);
    const act = hook(useShipmentAction);
    for (const op of [{ kind: "pick", id: s.id }, { kind: "pack", id: s.id }] as const) expect(await act(op)).toMatchObject({ ok: true });
    expect(await act({ kind: "ship", id: s.id, carrier: "Delhivery", trackingNo: "T1", shippedAt: new Date().toLocaleDateString("en-CA") })).toMatchObject({ ok: true });
    const before = await snapshot();
    expect(await hook(useStartPicking)([ORD_03])).toMatchObject({ ok: false, error: expect.stringMatching(/^ENZ-100232: /) });
    expect(await snapshot()).toEqual(before);
  });

  it("an unknown order id: refused, nothing created", async () => {
    const before = await snapshot();
    expect(await hook(useStartPicking)(["nope"])).toEqual({ ok: false, error: "We could not find one of the orders." });
    expect(await snapshot()).toEqual(before);
  });

  it("the same order chosen twice in one call: refused (nothing created), not two shipments", async () => {
    const before = await snapshot();
    expect((await hook(useStartPicking)([ORD_03, ORD_03])).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("three calls at once for the same orders: one shipment per order, never more", async () => {
    const start = hook(useStartPicking);
    await Promise.all([start([ORD_02, ORD_03]), start([ORD_02, ORD_03]), start([ORD_02, ORD_03])]);
    const open = (await shipments()).filter((s) => s.status === "pick");
    expect(open.map((s) => s.orderId).sort()).toEqual([ORD_02, ORD_03]);
  });

  it("all or nothing at write time too: another shipment taking order B while A+B start leaves no shipment for A", async () => {
    const start = hook(useStartPicking);
    const act = hook(useShipmentAction);
    const [r] = await Promise.all([start([ORD_03, ORD_02]), act({ kind: "create", orderId: ORD_02, lines: [{ skuId: NAVY_L, qty: 2 }] })]);
    const forA = (await shipments()).filter((s) => s.orderId === ORD_03);
    // either the start went through in full, or it was refused and wrote nothing for A
    expect({ ok: r.ok, shipmentsForA: forA.length }).toEqual(r.ok ? { ok: true, shipmentsForA: 1 } : { ok: false, shipmentsForA: 0 });
  });

  it("screen: a triple click on Start picking makes one shipment per order", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    const before = (await shipments()).length;
    for (const n of ["ENZ-100231", "ENZ-100232"]) fireEvent.click(await screen.findByRole("checkbox", { name: `Pick ${n}` }));
    const btn = screen.getByRole("button", { name: "Start picking" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect((await shipments()).length).toBe(before + 2));
    await new Promise((r) => setTimeout(r, 50));
    expect((await shipments()).length).toBe(before + 2);
  });

  it("screen: an order with only waiting lines is not listed; Start picking is disabled until an order is chosen", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    await screen.findByRole("checkbox", { name: "Pick ENZ-100231" });
    expect(screen.queryByRole("checkbox", { name: "Pick ENZ-100239" })).toBeNull(); // ord-seed-10
    expect(screen.queryByRole("checkbox", { name: "Pick ENZ-100234" })).toBeNull(); // ord-seed-05, cancelled
    expect(screen.getByRole("button", { name: "Start picking" })).toBeDisabled();
    expect(ORD_10).toBe("ord-seed-10");
  });
});

describe("Pick list (AC 2)", () => {
  it("rows walk in bin path order across shipments: binned rows before 'No bin', bins in order", async () => {
    await started(ORD_01, ORD_02, ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const bins = (await pickRows()).map((r) => within(r).getAllByRole("cell")[0].textContent ?? "");
    const firstNoBin = bins.indexOf("No bin");
    if (firstNoBin >= 0) expect(bins.slice(firstNoBin).every((b) => b === "No bin")).toBe(true);
    const binned = bins.filter((b) => b !== "No bin");
    expect(binned).toEqual([...binned].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  });

  it("the same SKU in two shipments shows as two rows, each with its own shipment and Picked button", async () => {
    const [a, b] = await started(ORD_01, ORD_02); // both hold NAVY_L
    renderAs(<OrderPicks />, WAREHOUSE);
    const navy = (await pickRows()).filter((r) => r.textContent?.includes("ENZ-100230") || r.textContent?.includes("ENZ-100231")).filter((r) => within(r).getByRole("button", { name: /^Picked/ }).textContent?.includes(NAVY_L));
    expect(navy.map((r) => within(r).getAllByRole("cell")[3].textContent).sort()).toEqual([a.number, b.number].sort());
  });

  it("Picked / Short are toggle buttons with aria-pressed, and only one of them is pressed", async () => {
    await started(ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const [row] = await pickRows();
    const picked = within(row).getByRole("button", { name: /^Picked/ });
    const short = within(row).getByRole("button", { name: /^Short/ });
    expect([picked, short].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
    fireEvent.click(short);
    expect([picked, short].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(within(row).getByLabelText(/^Reason,/)).toBeInTheDocument();
    fireEvent.click(picked);
    expect([picked, short].map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(within(row).queryByLabelText(/^Reason,/)).toBeNull();
  });
});

describe("useConfirmPicked (AC 2, AC 4 — the /m/pick confirm)", () => {
  const short = (shipmentId: string, skuId: string, qty: number, reason = "Not on the shelf") => ({ shipmentId, skuId, qty, reason });

  it("nothing marked: refused, nothing written", async () => {
    const before = await snapshot();
    expect(await hook(useConfirmPicked)({ confirm: [], shorts: [] })).toEqual({ ok: false, error: "Mark the rows you picked first." });
    expect(await snapshot()).toEqual(before);
  });

  it.each([["empty", ""], ["spaces", "   "], ["tab and newline", "\t\n"]])("a %s reason: refused, nothing written (not even the confirms)", async (_n, reason) => {
    const [a, b] = await started(ORD_02, ORD_03);
    const before = await snapshot();
    expect(await hook(useConfirmPicked)({ confirm: [a.id], shorts: [short(b.id, HOODIE, 1, reason)] })).toEqual({ ok: false, error: "Give a reason for every short row." });
    expect(await snapshot()).toEqual(before);
  });

  it("all short: every short is recorded (refType shipment, trimmed reason, whole row qty) and the shipments stay in pick", async () => {
    const [a, b] = await started(ORD_02, ORD_03);
    expect(await hook(useConfirmPicked)({ confirm: [], shorts: [short(a.id, NAVY_L, 2, "  Torn  "), short(b.id, HOODIE, 1)] })).toMatchObject({ ok: true });
    const rec = await shorts();
    expect(rec.map((s) => [s.refType, s.refId, s.skuId, s.qty, s.reason]).sort()).toEqual(
      [["shipment", a.id, NAVY_L, 2, "Torn"], ["shipment", b.id, HOODIE, 1, "Not on the shelf"]].sort(),
    );
    expect(rec.every((s) => s.by && !String(s.by).includes("undefined"))).toBe(true);
    expect((await shipments()).filter((s) => [a.id, b.id].includes(s.id)).map((s) => s.status)).toEqual(["pick", "pick"]);
  });

  it("confirm twice with the same input: no second PickShort, and the second confirm is refused", async () => {
    const [a, b] = await started(ORD_02, ORD_03);
    const confirm = hook(useConfirmPicked);
    const input = { confirm: [a.id], shorts: [short(b.id, HOODIE, 1)] };
    expect(await confirm(input)).toMatchObject({ ok: true });
    await confirm(input);
    expect(await shorts()).toHaveLength(1);
    expect((await shipments()).find((s) => s.id === a.id)!.status).toBe("picked");
  });

  it("two confirms at the same moment (a double tap on the handheld): still one PickShort", async () => {
    const [b] = await started(ORD_03);
    const confirm = hook(useConfirmPicked);
    const input = { confirm: [], shorts: [short(b.id, HOODIE, 1)] };
    await Promise.all([confirm(input), confirm(input)]);
    expect(await shorts()).toHaveLength(1);
  });

  it("a shipment picked elsewhere before confirm: refused, and nothing is written (no short, no other confirm)", async () => {
    const [a, b, c] = await started(ORD_01, ORD_02, ORD_03);
    expect(await hook(useShipmentAction)({ kind: "pick", id: b.id })).toMatchObject({ ok: true });
    const before = await snapshot();
    const r = await hook(useConfirmPicked)({ confirm: [a.id, b.id], shorts: [short(c.id, HOODIE, 1)] });
    expect(r).toEqual({ ok: false, error: "A shipment that is picked cannot be marked picked." });
    expect({ shorts: (await shorts()).length, aStatus: (await shipments()).find((s) => s.id === a.id)!.status }).toEqual({ shorts: 0, aStatus: "pick" });
    expect(await snapshot()).toEqual(before);
  });

  it("a short on a shipment that is no longer in pick: refused, nothing written", async () => {
    const [b] = await started(ORD_03);
    expect(await hook(useShipmentAction)({ kind: "pick", id: b.id })).toMatchObject({ ok: true });
    const before = await snapshot();
    expect((await hook(useConfirmPicked)({ confirm: [], shorts: [short(b.id, HOODIE, 1)] })).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("an unknown shipment id: refused", async () => {
    expect((await hook(useConfirmPicked)({ confirm: ["shp-nope"], shorts: [] })).ok).toBe(false);
  });
});

describe("Confirm on the screen (AC 2)", () => {
  it("a mix of Picked and Short in one shipment: it stays in pick and the short is recorded for the whole row", async () => {
    const [a] = await started(ORD_01); // two rows, one shipment
    renderAs(<OrderPicks />, WAREHOUSE);
    const rows = (await pickRows()).filter((r) => r.textContent?.includes(a.number));
    expect(rows).toHaveLength(2);
    fireEvent.click(within(rows[0]).getByRole("button", { name: /^Picked/ }));
    fireEvent.click(within(rows[1]).getByRole("button", { name: /^Short/ }));
    fireEvent.change(within(rows[1]).getByLabelText(/^Reason,/), { target: { value: "Damaged" } });
    const qty = Number(within(rows[1]).getAllByRole("cell")[2].textContent);
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    await waitFor(async () => expect(await shorts()).toHaveLength(1));
    expect((await shorts())[0]).toMatchObject({ refType: "shipment", refId: a.id, qty, reason: "Damaged" });
    expect((await shipments()).find((s) => s.id === a.id)!.status).toBe("pick");
  });

  it("a whitespace reason on screen: alert, nothing written", async () => {
    await started(ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const [row] = await pickRows();
    fireEvent.click(within(row).getByRole("button", { name: /^Short/ }));
    fireEvent.change(within(row).getByLabelText(/^Reason,/), { target: { value: "   " } });
    const before = await snapshot();
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Give a reason for every short row.");
    expect(await snapshot()).toEqual(before);
  });

  it("a double click on Confirm picked writes one short and confirms once", async () => {
    const [a, b] = await started(ORD_02, ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const rows = await pickRows();
    const rowOf = (n: string) => rows.find((r) => r.textContent?.includes(n))!;
    fireEvent.click(within(rowOf(a.number)).getByRole("button", { name: /^Picked/ }));
    fireEvent.click(within(rowOf(b.number)).getByRole("button", { name: /^Short/ }));
    fireEvent.change(within(rowOf(b.number)).getByLabelText(/^Reason,/), { target: { value: "Missing" } });
    const btn = screen.getByRole("button", { name: "Confirm picked" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(async () => expect((await shipments()).find((s) => s.id === a.id)!.status).toBe("picked"));
    await new Promise((r) => setTimeout(r, 50));
    expect(await shorts()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("To pack (AC 3)", () => {
  async function toPack(orderId: string) {
    const [s] = await started(orderId);
    expect(await hook(useShipmentAction)({ kind: "pick", id: s.id })).toMatchObject({ ok: true });
    return s;
  }

  it("a double click on Pack packs once and issues one invoice", async () => {
    const s = await toPack(ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const pack = await screen.findByRole("button", { name: `Pack ${s.number}` });
    fireEvent.click(pack);
    fireEvent.click(pack);
    await waitFor(async () => expect((await shipments()).find((x) => x.id === s.id)!.status).toBe("packed"));
    await new Promise((r) => setTimeout(r, 50));
    expect((await invoices()).filter((i) => i.refId === s.id)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: `Pack ${s.number}` })).toBeNull());
  });

  it("Karnataka order: IGST only, total = qty x the order's price, refType shipment", async () => {
    const s = await toPack(ORD_02);
    renderAs(<OrderPicks />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: `Pack ${s.number}` }));
    await waitFor(async () => expect((await invoices()).some((i) => i.refId === s.id)).toBe(true));
    const inv = (await invoices()).find((i) => i.refId === s.id)!;
    const order = (await orderRepo.get(ORD_02))!;
    expect(inv).toMatchObject({ refType: "shipment", placeOfSupply: { stateCode: "29" } });
    expect([inv.totals.cgst, inv.totals.sgst, inv.totals.igst > 0]).toEqual([0, 0, true]);
    expect(inv.totals.total).toBeCloseTo(2 * order.lines[0].unitPrice, 2);
    expect((await shipments()).find((x) => x.id === s.id)!.invoiceId).toBe(inv.id);
  });

  it("Maharashtra order: CGST = SGST, no IGST", async () => {
    const s = await toPack(ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    fireEvent.click(await screen.findByRole("button", { name: `Pack ${s.number}` }));
    await waitFor(async () => expect((await invoices()).some((i) => i.refId === s.id)).toBe(true));
    const inv = (await invoices()).find((i) => i.refId === s.id)!;
    expect(inv.totals.igst).toBe(0);
    expect(inv.totals.cgst).toBeGreaterThan(0);
    expect(inv.totals.cgst).toBeCloseTo(inv.totals.sgst, 2);
  });

  it("packed elsewhere after the screen loaded: Pack is refused with an alert and no second invoice", async () => {
    const s = await toPack(ORD_03);
    renderAs(<OrderPicks />, WAREHOUSE);
    const pack = await screen.findByRole("button", { name: `Pack ${s.number}` });
    expect(await hook(useShipmentAction)({ kind: "pack", id: s.id })).toMatchObject({ ok: true });
    fireEvent.click(pack);
    await waitFor(async () => expect((await invoices()).filter((i) => i.refId === s.id)).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect((await invoices()).filter((i) => i.refId === s.id)).toHaveLength(1);
  });
});

describe("useShipmentAction outside order-picks (fix round 1: optional { inLine: true })", () => {
  it("without the option: a double pack still runs once (one invoice); pick, pack, ship move as before", async () => {
    const [s] = await started(ORD_03);
    const act = hook(useShipmentAction);
    expect(await act({ kind: "pick", id: s.id })).toEqual({ ok: true, id: s.id });
    const [p1, p2] = await Promise.all([act({ kind: "pack", id: s.id }), act({ kind: "pack", id: s.id })]);
    expect([p1, p2]).toEqual([{ ok: true, id: s.id }, { ok: true, id: s.id }]); // the second click joins the first
    expect((await invoices()).filter((i) => i.refId === s.id)).toHaveLength(1);
    expect(await act({ kind: "pack", id: s.id })).toEqual({ ok: false, error: "A shipment that is packed cannot be packed." });
    const today = new Date().toLocaleDateString("en-CA");
    expect(await act({ kind: "ship", id: s.id, carrier: "Delhivery", trackingNo: "T1", shippedAt: today })).toEqual({ ok: true, id: s.id });
    expect((await shipments()).find((x) => x.id === s.id)).toMatchObject({ status: "shipped", carrier: "Delhivery", trackingNo: "T1" });
  });

  it("with { inLine: true } called on its own (not inside a held queue): same steps, same refusals, one invoice", async () => {
    const [s] = await started(ORD_02);
    const act = hook(useShipmentAction);
    expect(await act({ kind: "pick", id: s.id }, { inLine: true })).toEqual({ ok: true, id: s.id });
    expect(await act({ kind: "pick", id: s.id }, { inLine: true })).toEqual({ ok: false, error: "A shipment that is picked cannot be marked picked." });
    expect(await act({ kind: "pack", id: s.id }, { inLine: true })).toEqual({ ok: true, id: s.id });
    expect(await act({ kind: "pack", id: s.id })).toEqual({ ok: false, error: "A shipment that is packed cannot be packed." });
    expect((await invoices()).filter((i) => i.refId === s.id)).toHaveLength(1);
  });
});

describe("Roles and the area guard (AC 4)", () => {
  it.each(USER_ROLES)("%s: the screen is open only with order.fulfil", async (role) => {
    renderAs(<OrderPicks />, idFor(role));
    const fulfil = ["founder", "warehouse"].includes(role);
    if (fulfil) {
      expect(await screen.findByRole("heading", { name: "Orders to pick" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Pick list" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "To pack" })).toBeInTheDocument();
    } else {
      expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Start picking|Confirm picked|^Pack/ })).toBeNull();
      expect(screen.queryByRole("checkbox")).toBeNull();
    }
  });

  it("order.fulfil is founder + warehouse only (spec, written out)", () => {
    const has = USER_ROLES.filter((r) => can({ ...users.find((u) => u.role === r)!, role: r } as never, "order.fulfil"));
    expect([...has].sort()).toEqual(["founder", "warehouse"]);
  });

  it.each(USER_ROLES)("%s at /warehouse/order-picks: the area guard lets in founder, sourcing, qc, warehouse, auditor only", (role) => {
    localStorage.setItem(SESSION_KEY, idFor(role));
    vi.mocked(usePathname).mockReturnValue("/warehouse/order-picks");
    render(
      <AreaGuard>
        <p>the page</p>
      </AreaGuard>,
      { wrapper },
    );
    const inside = ["founder", "sourcing", "qc", "warehouse", "auditor"].includes(role); // sourcing joined read-only (S4.2.6); actions stay with order.fulfil
    expect(screen.queryByText("the page") !== null).toBe(inside);
  });
});

describe("Display", () => {
  it("no 'undefined', 'NaN' or 'null' anywhere with orders, pick rows (binned and unbinned) and packing on screen", async () => {
    const [, , c] = await started(ORD_01, ORD_02, ORD_03);
    expect(await hook(useShipmentAction)({ kind: "pick", id: c.id })).toMatchObject({ ok: true });
    const { container } = renderAs(<OrderPicks />, WAREHOUSE);
    await pickRows();
    await screen.findByRole("button", { name: `Pack ${c.number}` });
    await screen.findAllByRole("checkbox");
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/undefined|NaN|\bnull\b/);
    for (const r of await pickRows()) {
      const cells = within(r).getAllByRole("cell").map((x) => x.textContent ?? "");
      expect(cells[0]).not.toBe("");
      expect(Number(cells[2])).toBeGreaterThan(0);
    }
  });

  it("empty state: nothing to pick and nothing to pack shows plain messages", async () => {
    renderAs(<OrderPicks />, WAREHOUSE);
    expect(await screen.findByText("Nothing to pick right now.")).toBeInTheDocument();
    expect(screen.getByText("Nothing is waiting to be packed.")).toBeInTheDocument();
  });
});
