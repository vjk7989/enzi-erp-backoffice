import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { can } from "@enzi/domain/access";
import type { ApprovalRule } from "@enzi/domain/procurement/approvals";
import { PurchaseOrderSchema, poRequiredLevels, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { issuedQty, maxIssuable, requiredQty } from "@enzi/domain/procurement/work-order";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import rulesSeed from "@/src/data/seed/buying/approval-rules.json";
import materials from "@/src/data/seed/materials.json";
import suppliers from "@/src/data/seed/suppliers.json";
import users from "@/src/data/seed/users.json";
import { buyingOverview } from "../../attention/buying-numbers";
import { comingUp } from "../../attention/coming-up";
import { materialRepo } from "../materials/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { inGroup, PurchaseOrderList } from "./po-list";
import { PurchaseOrderPrint } from "./po-print";
import { renderAs } from "./test-utils";

/* Edge cases for SB2.1: work orders (job-work POs) on screen and in the seed. */

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  search = "";
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const RELEASED = "po-in-000222";
const IN_PROGRESS = "po-in-000223";
const ISSUED = "po-in-000224";
const KAVYA = "Kavya Apparels Tiruppur";
const STAMP = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const seedPo = (id: string) => PurchaseOrderSchema.parse({ ...pos.find((p) => p.id === id)!, ...STAMP });
const workOrders = pos.filter((p) => (p as { kind?: string }).kind === "job-work");
const mat = (id: string) => materials.find((m) => m.id === id);
const userById = (id: string) => users.find((u) => u.id === id);
const userByName = (name: string) => users.find((u) => u.name === name);
const RULES = rulesSeed.map((r) => ({ ...r, ...STAMP })) as ApprovalRule[];
const stored = (id: string) => poRepo.get(id);

const pick = async (combo: HTMLElement, option: RegExp) => {
  fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const openOptions = async (name: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
};
const openIssue = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Issue materials" }));
  return screen.findByRole("dialog");
};
const currentStep = () => document.querySelector('[data-slot="stepper"] li[aria-current="step"]')?.textContent;

/* ---------------- seed ---------------- */

describe("edge: seed work orders are consistent", () => {
  // Spec update (S5.11): a fifth job-work PO, the closed Lanka run PO-SG-000011, backs prd-000004.
  it("exactly five: four with Kavya Apparels numbered 222 to 225, and the closed Lanka PO-SG-000011, in the agreed statuses (225 is the S2.3.2 garment receipt)", () => {
    expect(workOrders.map((p) => [p.number, p.status])).toEqual([
      ["PO-IN-000222", "sent"],
      ["PO-IN-000223", "in-production"],
      ["PO-IN-000224", "materials-issued"],
      ["PO-IN-000225", "partly-received"],
      ["PO-SG-000011", "closed"],
    ]);
    expect(new Set(workOrders.filter((p) => p.number.startsWith("PO-IN-")).map((p) => p.supplierId))).toEqual(new Set(["sup-kavya"]));
    expect(workOrders.find((p) => p.number === "PO-SG-000011")).toMatchObject({ supplierId: "sup-lanka", companyId: "co-sg" });
    expect(suppliers.find((s) => s.id === "sup-kavya")?.name).toBe(KAVYA);
    expect(new Set(pos.map((p) => p.number)).size).toBe(pos.length);
    expect(new Set(pos.map((p) => p.id)).size).toBe(pos.length);
  });

  it("each parses with the schema; lines are garments and components are real non-garment materials", () => {
    for (const w of workOrders) {
      const po = seedPo(w.id);
      expect(po.lines.length).toBeGreaterThan(0);
      for (const l of po.lines) expect(mat(l.materialId)?.kind).toBe("garment");
      expect(po.components?.length).toBeGreaterThan(0);
      for (const c of po.components!) {
        expect(mat(c.materialId), c.materialId).toBeDefined();
        expect(mat(c.materialId)!.kind).not.toBe("garment");
        expect(c.uom).toBe(mat(c.materialId)!.uom);
      }
      expect(new Set(po.components!.map((c) => c.materialId)).size).toBe(po.components!.length);
    }
  });

  it("issues match the status: 222 none, 223 one partial, 224 at least one", () => {
    expect(seedPo(RELEASED).issues ?? []).toHaveLength(0);
    const p223 = seedPo(IN_PROGRESS);
    expect(p223.issues).toHaveLength(1);
    expect(p223.components!.some((c) => issuedQty(p223, c.materialId) < requiredQty(p223, c))).toBe(true);
    expect(seedPo(ISSUED).issues!.length).toBeGreaterThan(0);
  });

  it("no seeded issue passes required + 5%, and every issue is of a component by someone who may issue", () => {
    for (const w of workOrders) {
      const po = seedPo(w.id);
      for (const c of po.components!) expect(issuedQty(po, c.materialId)).toBeLessThanOrEqual(maxIssuable(po, c));
      for (const i of po.issues ?? []) {
        for (const l of i.lines) expect(po.components!.map((c) => c.materialId)).toContain(l.materialId);
        const by = userByName(i.by);
        expect(by, i.by).toBeDefined();
        expect(can(by as never, "receipt.post")).toBe(true);
        expect(po.history.some((h) => h.at === i.at && h.text.startsWith("Issued materials"))).toBe(true);
      }
    }
  });

  it("released straight out: each total is under the ₹1,00,000 rule and equals the stored approved total", () => {
    for (const w of workOrders) {
      const po = seedPo(w.id);
      expect(poTotals(po).totalInr).toBe(po.approvedTotalInr);
      expect(poRequiredLevels(po, RULES)).toEqual([]);
      expect(po.approval).toBeUndefined();
    }
  });

  it("history is newest first and the owner is a real user", () => {
    for (const w of workOrders) {
      const at = w.history.map((h) => h.at);
      expect(at).toEqual([...at].sort().reverse());
      expect(userById(w.ownerId)).toBeDefined();
    }
  });

  it("the seed approval rules include the work-order rule at ₹1,00,000 for the founder", () => {
    expect(RULES.filter((r) => r.document === "work-order")).toEqual([expect.objectContaining({ minValueInr: 100000, levels: ["founder"], active: true })]);
  });

  it("two garment materials were added, and the stores are on v2", async () => {
    expect(materials.filter((m) => m.kind === "garment").map((m) => m.id).sort()).toEqual(["mat-gar-drift-jogger", "mat-gar-pace-tee"]);
    await materialRepo.update("mat-gar-pace-tee", { needsSample: true });
    await poRepo.update(RELEASED, { notes: "x" });
    expect(localStorage.getItem("enzi:v2:materials")).not.toBeNull();
    expect(localStorage.getItem("enzi:v2:purchase-orders")).not.toBeNull();
    expect(localStorage.getItem("enzi:v1:materials")).toBeNull();
    expect(localStorage.getItem("enzi:v1:purchase-orders")).toBeNull();
  });

  it("an old v1 browser store is ignored: the v2 seed (with work orders) loads", async () => {
    localStorage.setItem("enzi:v1:purchase-orders", JSON.stringify([]));
    localStorage.setItem("enzi:v1:materials", JSON.stringify([]));
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(pos.length);
    expect(await stored(ISSUED)).toMatchObject({ kind: "job-work", status: "materials-issued" });
    expect((await materialRepo.list({ pageSize: 500 })).total).toBe(materials.length);
  });
});

/* ---------------- list ---------------- */

describe("edge: the Work orders chip", () => {
  it("counts and shows exactly the job-work orders, whatever their status", async () => {
    search = "group=work-orders";
    renderAs(<PurchaseOrderList />);
    const chip = await screen.findByRole("radio", { name: new RegExp(`^Work orders ${workOrders.length}$`) });
    expect(chip).toBeChecked();
    const table = screen.getByRole("table");
    const shown = within(table).queryAllByText(/^PO-(IN|SG)-\d{6}$/).map((e) => e.textContent).sort();
    expect(shown).toEqual(workOrders.map((p) => p.number).sort());
    expect(within(table).getAllByText("Work order")).toHaveLength(workOrders.length);
  });

  it("uses work-order words for the status: Released, Materials issued, In progress", async () => {
    search = "group=work-orders";
    renderAs(<PurchaseOrderList />);
    const table = await screen.findByRole("table");
    await within(table).findByText("PO-IN-000222");
    for (const label of ["Released", "Materials issued", "In progress"]) expect(within(table).getByText(label)).toBeInTheDocument();
    expect(within(table).queryByText("Sent")).not.toBeInTheDocument();
    expect(within(table).queryByText("In production")).not.toBeInTheDocument();
  });

  it("inGroup: work orders also stay in Open; a cancelled work order is in Work orders and Closed, not Open", () => {
    const w = seedPo(ISSUED);
    expect(inGroup(w, "open", "2026-12-10")).toBe(true);
    const c = { ...w, status: "cancelled" as const };
    expect(inGroup(c, "work-orders", "2026-12-10")).toBe(true);
    expect(inGroup(c, "closed", "2026-12-10")).toBe(true);
    expect(inGroup(c, "open", "2026-12-10")).toBe(false);
    expect(inGroup({ ...w, kind: "goods" }, "work-orders", "2026-12-10")).toBe(false);
  });

  it("read-only roles see no New work order link", async () => {
    renderAs(<PurchaseOrderList />, "usr-anil");
    await screen.findByRole("radio", { name: /^Work orders/ });
    expect(screen.queryByRole("link", { name: /New work order/ })).not.toBeInTheDocument();
  });
});

/* ---------------- form ---------------- */

describe("edge: the new work-order form", () => {
  it("offers garments for lines and only non-garments for supplied materials", async () => {
    search = "kind=job-work";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByRole("heading", { level: 1, name: "New work order" })).toBeInTheDocument();
    const lineOptions = await openOptions("Material, line 1");
    expect(lineOptions.length).toBe(2);
    expect(lineOptions.every((o) => /^GAR-/.test(o))).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
    const compOptions = await openOptions("Supplied material, row 1");
    expect(compOptions.length).toBe(materials.filter((x) => x.kind !== "garment" && x.kind !== "service").length);
    expect(compOptions.some((o) => /^GAR-/.test(o))).toBe(false);
  });

  it("a goods order offers no garments and has no supplied-materials section", async () => {
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByRole("heading", { level: 1, name: "New purchase order" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "What ENZI supplies" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save and send" })).toBeInTheDocument();
    const options = await openOptions("Material, line 1");
    expect(options.length).toBe(materials.filter((x) => x.kind !== "garment" && x.kind !== "service").length);
    expect(options.some((o) => /^GAR-/.test(o))).toBe(false);
  });

  it("removing every supplied material is refused in plain words and nothing is saved", async () => {
    search = "kind=job-work";
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: /Remove material 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Add at least one material ENZI supplies")).toBeInTheDocument();
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(pos.length);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save and release" })).toBeInTheDocument();
  });

  it("a supplied material with no quantity per unit is refused", async () => {
    search = "kind=job-work";
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Kavya Apparels Tiruppur/);
    await pick(screen.getByRole("combobox", { name: "Deliver to" }), /^Bhiwandi/);
    await pick(screen.getByRole("combobox", { name: "Material, line 1" }), /GAR-PACE-TEE/);
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Due date, line 1"), { target: { value: "2026-12-30" } });
    await pick(screen.getByRole("combobox", { name: "Supplied material, row 1" }), /FAB-JER-EMB/);
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(pos.length);
    fireEvent.change(screen.getByLabelText("Quantity per unit, row 1"), { target: { value: "0.22" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const created = (await poRepo.list({ pageSize: 500 })).items.find((p) => !pos.some((s) => s.id === p.id))!;
    expect(created).toMatchObject({ kind: "job-work", status: "draft", components: [{ materialId: "mat-jer-ember", qtyPerUnit: 0.22, uom: "kg" }] });
    expect(created.issues).toBeUndefined();
  });
});

/* ---------------- detail ---------------- */

describe("edge: work-order detail", () => {
  it("released: no Mark confirmed, no Start work, no delivery yet; Issue materials and Cancel are there", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    expect(await screen.findByRole("button", { name: "Issue materials" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark confirmed" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start work" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Record a delivery" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel the order" })).toBeInTheDocument();
    expect(screen.getByText("Nothing has been issued yet.")).toBeInTheDocument();
  });

  it("the stepper uses work-order words: the released order's current step reads Released", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    await screen.findByLabelText("Materials supplied by ENZI");
    expect(currentStep()).toBe("Released");
  });

  it("the stepper on a materials-issued order is at Materials issued, with no Confirmed or Shipped step", async () => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />);
    await screen.findByLabelText("Materials supplied by ENZI");
    expect(currentStep()).toBe("Materials issued");
    const steps = [...document.querySelectorAll('[data-slot="stepper"] li')].map((l) => l.textContent);
    expect(steps).toHaveLength(7);
    expect(steps).not.toContain("Confirmed");
    expect(steps).not.toContain("Shipped");
  });

  it("in progress offers Record a delivery as the main action and no Start work", async () => {
    renderAs(<PurchaseOrderDetail id={IN_PROGRESS} />);
    expect(await screen.findByRole("link", { name: "Record a delivery" })).toHaveAttribute("href", `/buying/receipts/new?po=${IN_PROGRESS}`);
    expect(screen.queryByRole("button", { name: "Start work" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark shipped" })).not.toBeInTheDocument();
  });

  it.each([
    ["auditor", "usr-anil"],
    ["designer", "usr-kabir"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
    ["store", "usr-priya"],
  ])("%s sees the components but cannot issue", async (_role, id) => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />, id);
    expect(await screen.findByLabelText("Materials supplied by ENZI")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument();
  });

  it.each([
    ["warehouse", "usr-rajesh"],
    ["sourcing", "usr-aditi"],
    ["founder", "usr-sujith"],
  ])("%s may issue", async (_role, id) => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />, id);
    expect(await screen.findByRole("button", { name: "Issue materials" })).toBeInTheDocument();
  });

  it("a goods order has no components card and no Issue materials", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000218" />);
    expect(await screen.findByRole("button", { name: "Mark confirmed" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Materials supplied by ENZI")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument();
    expect(screen.queryByText("Work order")).not.toBeInTheDocument();
    expect(currentStep()).toBe("Sent");
  });
});

describe("edge: the Issue materials dialog", () => {
  // 222: jersey 0.22 kg × 1200 = 264 kg, limit 277.2 kg; rib 0.03 × 1200 = 36 kg; labels 1200 pcs.
  it.each(["", "0", "-5", "abc"])("%j alone is refused as nothing to issue, and nothing is written", async (value) => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    const dialog = await openIssue();
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect(await within(dialog).findByText("Enter a quantity to issue")).toBeInTheDocument();
    expect((await stored(RELEASED))!.issues).toBeUndefined();
    expect((await stored(RELEASED))!.status).toBe("sent");
  });

  it("exactly required + 5% is accepted", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    const dialog = await openIssue();
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "277.2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    await waitFor(async () => expect((await stored(RELEASED))!.issues).toHaveLength(1));
    expect(issuedQty((await stored(RELEASED))!, "mat-jer-ember")).toBe(277.2);
    expect(toast).toHaveBeenCalledWith("Materials issued.");
  });

  it("0.01 over required + 5% is refused, naming the material", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    const dialog = await openIssue();
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "277.21" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect(await within(dialog).findByText(/Single jersey 180 gsm.*more than the 5% allowed/)).toBeInTheDocument();
    expect((await stored(RELEASED))!.issues).toBeUndefined();
  });

  it("several materials in one issue are one record; blank ones are left out", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    const dialog = await openIssue();
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "100.5" } });
    fireEvent.change(within(dialog).getByLabelText(/Woven main label/), { target: { value: "1200" } });
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "  first lot  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    await waitFor(async () => expect((await stored(RELEASED))!.issues).toHaveLength(1));
    const po = (await stored(RELEASED))!;
    expect(po.issues![0]).toMatchObject({ by: "Rajesh Patil", note: "first lot", lines: [{ materialId: "mat-jer-ember", qty: 100.5 }, { materialId: "mat-lbl-wov-main", qty: 1200 }] });
    expect(po.status).toBe("materials-issued");
    expect(po.history[0].text).toBe("Issued materials (2 lines)");
  });

  it("a partial issue on top of the seeded one adds up; the to-issue column follows", async () => {
    renderAs(<PurchaseOrderDetail id={IN_PROGRESS} />, "usr-rajesh");
    const dialog = await openIssue();
    // French terry: 360 kg needed, 200 issued, limit 378 → 178 more is exactly the limit.
    fireEvent.change(within(dialog).getByLabelText(/French terry 280 gsm/), { target: { value: "178" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue" }));
    await waitFor(async () => expect((await stored(IN_PROGRESS))!.issues).toHaveLength(2));
    const po = (await stored(IN_PROGRESS))!;
    expect(issuedQty(po, "mat-try-charcoal")).toBe(378);
    expect(po.status).toBe("in-production");
    const card = await screen.findByLabelText("Materials supplied by ENZI");
    await waitFor(() => expect(within(card).getAllByRole("row")[1]).toHaveTextContent("378 kg"));
  });

  it("Cancel closes the dialog and writes nothing", async () => {
    renderAs(<PurchaseOrderDetail id={RELEASED} />, "usr-rajesh");
    const dialog = await openIssue();
    fireEvent.change(within(dialog).getByLabelText(/Single jersey 180 gsm/), { target: { value: "10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect((await stored(RELEASED))!.issues).toBeUndefined();
  });
});

describe("edge: statuses that refuse an issue on screen", () => {
  it.each(["draft", "pending-approval", "cancelled", "received", "closed"] as const)("%s shows the components but no Issue materials", async (status) => {
    await poRepo.update(ISSUED, { status });
    renderAs(<PurchaseOrderDetail id={ISSUED} />, "usr-rajesh");
    const card = await screen.findByLabelText("Materials supplied by ENZI");
    expect(within(card).getByText(/Labels in full, fabric in part/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument();
  });
});

describe("edge: release, approval and copy", () => {
  it("a draft under ₹1,00,000 is released straight away with work-order words", async () => {
    await poRepo.update(RELEASED, { status: "draft", approvedTotalInr: undefined });
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: `Release to ${KAVYA}` }));
    await waitFor(async () => expect((await stored(RELEASED))!.status).toBe("sent"));
    expect(toast).toHaveBeenCalledWith(`Released to ${KAVYA}.`);
    expect(screen.queryByRole("button", { name: `Send to ${KAVYA}` })).not.toBeInTheDocument();
  });

  it("a draft at exactly ₹1,00,000 waits for the founder", async () => {
    // 1,000 pcs × ₹100, no tax: exactly ₹1,00,000.
    const p = seedPo(RELEASED);
    await poRepo.update(RELEASED, { status: "draft", approvedTotalInr: undefined, lines: [{ ...p.lines[0], qty: 1000, rate: 100, taxPct: 0 }] });
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: `Release to ${KAVYA}` }));
    await waitFor(async () => expect((await stored(RELEASED))!.status).toBe("pending-approval"));
    const po = (await stored(RELEASED))!;
    expect(poTotals(po).totalInr).toBe(100000);
    expect(po.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });

  it("₹99,999 (one rupee under) is released straight away", async () => {
    const p = seedPo(RELEASED);
    await poRepo.update(RELEASED, { status: "draft", approvedTotalInr: undefined, lines: [{ ...p.lines[0], qty: 1000, rate: 99.999, taxPct: 0 }] });
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: `Release to ${KAVYA}` }));
    await waitFor(async () => expect((await stored(RELEASED))!.status).toBe("sent"));
  });

  it("the founder approving a waiting work order toasts Approved and released", async () => {
    const p = seedPo(RELEASED);
    await poRepo.update(RELEASED, { status: "draft", approvedTotalInr: undefined, lines: [{ ...p.lines[0], qty: 1000, rate: 100, taxPct: 0 }] });
    const first = renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: `Release to ${KAVYA}` }));
    await waitFor(async () => expect((await stored(RELEASED))!.status).toBe("pending-approval"));
    first.unmount();
    vi.mocked(toast).mockClear();
    renderAs(<PurchaseOrderDetail id={RELEASED} />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(async () => expect((await stored(RELEASED))!.status).toBe("sent"));
    expect(toast).toHaveBeenCalledWith(`Approved and released to ${KAVYA}.`);
  });

  it("Start work on materials-issued says Work started and lands on In progress", async () => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start work" }));
    await waitFor(async () => expect((await stored(ISSUED))!.status).toBe("in-production"));
    expect(toast).toHaveBeenCalledWith("Work started.");
    expect((await stored(ISSUED))!.history[0].text).toBe("Started work");
  });

  it("warehouse cannot Start work (po.transition), though it may issue", async () => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />, "usr-rajesh");
    expect(await screen.findByRole("button", { name: "Issue materials" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start work" })).not.toBeInTheDocument();
  });

  it("Duplicate keeps the kind and components but not the issues", async () => {
    renderAs(<PurchaseOrderDetail id={IN_PROGRESS} />);
    fireEvent.pointerDown(await screen.findByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(async () => expect((await poRepo.list({ pageSize: 500 })).total).toBe(pos.length + 1));
    const copy = (await poRepo.list({ pageSize: 500 })).items.find((p) => !pos.some((s) => s.id === p.id))!;
    expect(copy).toMatchObject({ kind: "job-work", status: "draft", components: seedPo(IN_PROGRESS).components });
    expect(copy.issues ?? []).toHaveLength(0);
  });
});

describe("edge: cancelling a work order after an issue", () => {
  it("records what the code does: cancelled, the issue history stays visible, nothing more can be issued", async () => {
    renderAs(<PurchaseOrderDetail id={ISSUED} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the order" }));
    const dialog = await screen.findByRole("dialog");
    await pick(await screen.findByRole("combobox", { name: "Reason" }), /^Duplicate$/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel the order" }));
    await waitFor(async () => expect((await stored(ISSUED))!.status).toBe("cancelled"));
    const po = (await stored(ISSUED))!;
    expect(po.issues).toEqual(seedPo(ISSUED).issues);
    const card = await screen.findByLabelText("Materials supplied by ENZI");
    expect(within(card).getByText(/Labels in full, fabric in part/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue materials" })).not.toBeInTheDocument();
  });

  it("an in-progress work order offers no Cancel the order", async () => {
    renderAs(<PurchaseOrderDetail id={IN_PROGRESS} />);
    await screen.findByLabelText("Materials supplied by ENZI");
    expect(screen.queryByRole("button", { name: "Cancel the order" })).not.toBeInTheDocument();
  });
});

/* ---------------- print ---------------- */

describe("edge: work-order print with components and discount", () => {
  it("a discounted work order shows the Discount column and the supplied-materials table with required and issued", async () => {
    const p = seedPo(IN_PROGRESS);
    await poRepo.update(IN_PROGRESS, { lines: [{ ...p.lines[0], discountPct: 10 }] });
    renderAs(<PurchaseOrderPrint id={IN_PROGRESS} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Work order" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Discount" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Item to make" })).toBeInTheDocument();
    const section = screen.getByText("Materials supplied by ENZI").closest("section")!;
    const rows = within(section).getAllByRole("row");
    expect(rows).toHaveLength(1 + p.components!.length);
    expect(rows[1]).toHaveTextContent(/French terry 280 gsm/);
    expect(rows[1]).toHaveTextContent("0.45 kg");
    expect(rows[1]).toHaveTextContent("360 kg");
    expect(rows[1]).toHaveTextContent("200 kg");
    expect(rows[2]).toHaveTextContent("800 pcs");
  });

  it("the released order prints Status: Released and Issued 0", async () => {
    renderAs(<PurchaseOrderPrint id={RELEASED} />);
    expect(await screen.findByText("Status: Released")).toBeInTheDocument();
    const section = screen.getByText("Materials supplied by ENZI").closest("section")!;
    expect(within(section).getAllByRole("row")[1]).toHaveTextContent("0 kg");
  });

  it("a work order with no components prints no supplied-materials table", async () => {
    await poRepo.update(RELEASED, { components: [] });
    renderAs(<PurchaseOrderPrint id={RELEASED} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Work order" })).toBeInTheDocument();
    expect(screen.queryByText("Materials supplied by ENZI")).not.toBeInTheDocument();
  });

  it("a goods order with a discount keeps Purchase order, Material and no components", async () => {
    const p = seedPo("po-in-000218");
    await poRepo.update("po-in-000218", { lines: p.lines.map((l) => ({ ...l, discountPct: 5 })) });
    renderAs(<PurchaseOrderPrint id="po-in-000218" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Purchase order" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Material" })).toBeInTheDocument();
    expect(screen.getByText("Status: Sent")).toBeInTheDocument();
    expect(screen.queryByText("Materials supplied by ENZI")).not.toBeInTheDocument();
  });
});

/* ---------------- committed and live ---------------- */

describe("edge: materials-issued counts as committed and live", () => {
  const all = pos.map((p) => PurchaseOrderSchema.parse({ ...p, ...STAMP }));
  const asSent = (po: PurchaseOrder) => ({ ...po, status: "sent" as const });

  it("open count and value include it exactly as if it were sent", () => {
    const d = { rfqs: [], requisitions: [], awaitingDecision: 0 };
    const a = buyingOverview({ ...d, pos: all }, "2026-12-10");
    const b = buyingOverview({ ...d, pos: all.map((p) => (p.status === "materials-issued" ? asSent(p) : p)) }, "2026-12-10");
    expect(a.openCount).toBe(b.openCount);
    expect(a.openValueInr).toBe(b.openValueInr);
    expect(a.committedInr).toBe(b.committedInr);
    expect(a.topSuppliers).toEqual(b.topSuppliers);
  });

  it("a late materials-issued order is in the late list", () => {
    const w = { ...seedPo(ISSUED), lines: seedPo(ISSUED).lines.map((l) => ({ ...l, dueDate: "2026-12-01" })) };
    const r = buyingOverview({ pos: [w], rfqs: [], requisitions: [], awaitingDecision: 0 }, "2026-12-10");
    expect(r.late.map((x) => x.po.id)).toEqual([ISSUED]);
    expect(r.late[0].daysLate).toBe(9);
  });

  it("Coming up lists its line falling due this week", () => {
    const w = { ...seedPo(ISSUED), lines: seedPo(ISSUED).lines.map((l) => ({ ...l, dueDate: "2026-12-12" })) };
    const items = comingUp({ pos: [w], contracts: [], supplierName: () => KAVYA, materialName: () => "Pace Tee" }, { id: "usr-sujith", role: "founder" }, "2026-12-10");
    expect(items).toHaveLength(1);
    expect(items[0].text).toContain(KAVYA);
    expect(comingUp({ pos: [{ ...w, status: "cancelled" }], contracts: [], supplierName: () => KAVYA, materialName: () => "x" }, { id: "usr-sujith", role: "founder" }, "2026-12-10")).toEqual([]);
  });
});

describe("edge: the Sent or confirmed tile and its list link agree", () => {
  const LINK = "status=sent,materials-issued,confirmed";
  const listed = () =>
    within(screen.getByRole("table"))
      .queryAllByText(/^PO-(IN|SG)-\d{6}$/)
      .map((e) => e.textContent)
      .sort();

  it("the tile counts materials-issued, and the list behind its link shows the same orders", async () => {
    const all = pos.map((p) => PurchaseOrderSchema.parse({ ...p, ...STAMP }));
    const tile = buyingOverview({ pos: all, rfqs: [], requisitions: [], awaitingDecision: 0 }, "2026-12-10").pipeline;
    const expected = all.filter((p) => ["sent", "materials-issued", "confirmed"].includes(p.status));
    expect(expected.some((p) => p.status === "materials-issued")).toBe(true);
    expect(tile.sentOrConfirmed).toBe(expected.length);
    search = LINK;
    renderAs(<PurchaseOrderList />);
    await screen.findByText("PO-IN-000224");
    expect(listed()).toEqual(expected.map((p) => p.number).sort());
    expect(listed()).toHaveLength(tile.sentOrConfirmed);
  });

  it("after an issue moves a released order on, tile and list still agree", async () => {
    await poRepo.update(RELEASED, { status: "materials-issued" });
    const all = (await poRepo.list({ pageSize: 500 })).items;
    const tile = buyingOverview({ pos: all, rfqs: [], requisitions: [], awaitingDecision: 0 }, "2026-12-10").pipeline;
    search = LINK;
    renderAs(<PurchaseOrderList />);
    await screen.findByText("PO-IN-000222");
    expect(listed()).toHaveLength(tile.sentOrConfirmed);
  });
});
