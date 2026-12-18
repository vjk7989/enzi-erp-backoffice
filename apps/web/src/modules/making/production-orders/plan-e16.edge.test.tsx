import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { orderRepo } from "@/src/modules/selling/orders/data";
import { styleRepo } from "@/src/modules/stock/styles/data";

import { productionOrderRepo } from "./data";
import { ProductionOrderForm } from "./form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const L222 = "po-in-000222-l1";
const STANDARD = ["cut", "stitch", "finish", "pack"];
const ALT = {
  name: "Embroidered",
  stages: [
    { name: "cut", mode: "in-house" as const },
    { name: "embroidery", mode: "job-work" as const },
    { name: "stitch", mode: "in-house" as const },
    { name: "finish", mode: "in-house" as const },
    { name: "pack", mode: "in-house" as const },
  ],
};

const withAlternate = (alt: { name: string; stages: { name: string; mode: "in-house" | "job-work" }[] } = ALT) => styleRepo.update("sty-pace-tee", { altStages: alt });
const form = () => {
  localStorage.setItem(SESSION_KEY, "usr-aditi");
  return render(<ProductionOrderForm po="po-in-000222" line={L222} />, { wrapper: AppProviders });
};
const open = async (combo: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return screen.findAllByRole("option");
};
const pickOption = async (combo: string, option: string | RegExp) => {
  const hit = (await open(combo)).find((o) => (typeof option === "string" ? o.textContent === option : option.test(o.textContent ?? "")));
  expect(hit, String(option)).toBeDefined();
  fireEvent.click(hit!);
};
const options = async (combo: string) => {
  const all = (await open(combo)).map((o) => o.textContent);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return all;
};
const dateIds = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="date"]')).map((i) => i.id.replace(/^prd-plan-/, ""));
const saved = async () => (await productionOrderRepo.list({ pageSize: 100 })).items.find((o) => o.poLineId === L222);

type Line = { skuId: string; qty: number; shippedQty?: number; cancelledQty?: number };
const addOrder = async (number: string, lines: Line[]) => {
  const base = (await orderRepo.get("ord-seed-16"))!;
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = base as typeof base & { createdAt?: string; updatedAt?: string };
  await orderRepo.create({
    ...rest,
    number,
    lines: lines.map((l) => ({ skuId: l.skuId, qty: l.qty, unitPrice: 2299, reservedQty: 0, shippedQty: l.shippedQty ?? 0, cancelledQty: l.cancelledQty ?? 0, returnedQty: 0 })),
  } as never);
};

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("E16.11 AC1: stage list", () => {
  it("labels the alternate list with its name and raw stage names, Standard first and selected by default", async () => {
    await withAlternate();
    form();
    expect(await options("Stage list")).toEqual(["Standard (cut, stitch, finish, pack)", "Embroidered (cut, embroidery, stitch, finish, pack)"]);
    expect(screen.getByRole("combobox", { name: "Stage list" })).toHaveTextContent("Standard (cut, stitch, finish, pack)");
    expect(dateIds()).toEqual([...STANDARD, "final", "exFactory"]);
  });

  it("shows the chosen alternate in the trigger and fills the evenly spread default plan, final and ex-factory last", async () => {
    await withAlternate();
    form();
    await pickOption("Stage list", /^Embroidered/);
    expect(screen.getByRole("combobox", { name: "Stage list" })).toHaveTextContent("Embroidered (cut, embroidery, stitch, finish, pack)");
    expect(dateIds()).toEqual(["cut", "embroidery", "stitch", "finish", "pack", "final", "exFactory"]);
    // due 2027-01-05: 21, 17, 12, 8, 3 days before; final 2 days before
    expect(screen.getByLabelText("Cut")).toHaveValue("2026-12-15");
    expect(screen.getByLabelText("Embroidery")).toHaveValue("2026-12-19");
    expect(screen.getByLabelText("Stitch")).toHaveValue("2026-12-24");
    expect(screen.getByLabelText("Finish")).toHaveValue("2026-12-28");
    expect(screen.getByLabelText("Pack")).toHaveValue("2027-01-02");
    expect(screen.getByLabelText("Final inspection")).toHaveValue("2027-01-03");
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2027-01-05");
  });

  it("keeps Final inspection and Ex-factory last even when the alternate list does not end in pack", async () => {
    await withAlternate({ name: "Quick", stages: [{ name: "pack", mode: "in-house" }, { name: "cut", mode: "job-work" }] });
    form();
    expect(await options("Stage list")).toContain("Quick (pack, cut)");
    await pickOption("Stage list", /^Quick/);
    expect(dateIds()).toEqual(["pack", "cut", "final", "exFactory"]);
    expect(screen.queryByLabelText("Stitch")).toBeNull();
    expect(screen.queryByLabelText("Finish")).toBeNull();
  });

  it("labels a multi-word stage by stageLabel (first letter capitalised)", async () => {
    await withAlternate({ name: "Hand finished", stages: [{ name: "cut", mode: "in-house" }, { name: "hand work", mode: "job-work" }, { name: "pack", mode: "in-house" }] });
    form();
    await pickOption("Stage list", /^Hand finished/);
    expect(screen.getByText("Hand work")).toBeInTheDocument();
    expect(screen.getByLabelText("Hand work")).toHaveAttribute("type", "date");
  });

  it("resets edited dates when switching to the alternate and back to Standard", async () => {
    await withAlternate();
    form();
    await screen.findByRole("combobox", { name: "Stage list" });
    const cutDefault = (screen.getByLabelText("Cut") as HTMLInputElement).value;
    fireEvent.change(screen.getByLabelText("Ex-factory"), { target: { value: "2027-02-01" } });
    await pickOption("Stage list", /^Embroidered/);
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2027-01-05");
    fireEvent.change(screen.getByLabelText("Embroidery"), { target: { value: "2026-12-20" } });
    await pickOption("Stage list", /^Standard/);
    expect(screen.queryByLabelText("Embroidery")).toBeNull();
    expect(screen.getByLabelText("Cut")).toHaveValue(cutDefault);
    expect(screen.getByLabelText("Cut")).toHaveValue("2026-12-15");
    expect(screen.getByLabelText("Stitch")).toHaveValue("2026-12-26");
  });

  it("resets the list, made-for and dates when another line (other due date, other style) is chosen", async () => {
    await withAlternate();
    await productionOrderRepo.remove("prd-000001"); // frees po-in-000224 (pace-tee, due 2027-01-12)
    await productionOrderRepo.remove("prd-000002"); // frees po-in-000223 (flex-jogger, due 2026-12-28)
    form();
    await pickOption("Stage list", /^Embroidered/);
    await pickOption("Made for", "Customer order");
    await pickOption("Customer order", "ENZ-100245");

    await pickOption("Job-work order line", /^PO-IN-000224/);
    expect(await screen.findByRole("combobox", { name: "Stage list" })).toHaveTextContent(/^Standard/);
    expect(screen.getByRole("combobox", { name: "Made for" })).toHaveTextContent("Stock");
    expect(screen.queryByRole("combobox", { name: "Customer order" })).toBeNull();
    expect(screen.queryByLabelText("Embroidery")).toBeNull();
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2027-01-12");

    await pickOption("Stage list", /^Embroidered/);
    await pickOption("Job-work order line", /^PO-IN-000223/);
    expect(await options("Stage list")).toEqual(["Standard (cut, stitch, finish, pack)"]);
    expect(screen.getByLabelText("Ex-factory")).toHaveValue("2026-12-28");
    expect(dateIds()).toEqual([...STANDARD, "final", "exFactory"]);
  });
});

describe("E16.11 AC2: made for and the customer-order filter", () => {
  it("labels Made for options Stock and Customer order, with an accessible Customer order picker and placeholder", async () => {
    form();
    expect((await options("Made for")).sort()).toEqual(["Customer order", "Stock"]);
    expect(screen.getByText("Made for")).toBeInTheDocument();
    await pickOption("Made for", "Customer order");
    const picker = await screen.findByRole("combobox", { name: "Customer order" });
    expect(picker).toHaveTextContent("Choose a customer order");
    expect(picker).toHaveAttribute("id", "prd-customer-order");
  });

  it("lists only orders with open pieces of this style AND colour on the same line, by number", async () => {
    await addOrder("ENZ-900001", [{ skuId: "sku-pace-tee-ember-m", qty: 2, shippedQty: 2 }]); // fully shipped
    await addOrder("ENZ-900002", [{ skuId: "sku-pace-tee-ember-m", qty: 2, cancelledQty: 2 }]); // fully cancelled
    await addOrder("ENZ-900003", [{ skuId: "sku-pace-tee-ember-m", qty: 3, cancelledQty: 1, shippedQty: 2 }]); // open 0
    await addOrder("ENZ-900004", [{ skuId: "sku-pace-tee-ember-m", qty: 3, cancelledQty: 1, shippedQty: 1 }]); // open 1
    await addOrder("ENZ-900005", [{ skuId: "sku-pace-tee-charcoal-m", qty: 2 }]); // other colour
    await addOrder("ENZ-900006", [{ skuId: "sku-base-layer-ember-m", qty: 2 }]); // other style, same colour
    await addOrder("ENZ-900007", [
      { skuId: "sku-pace-tee-ember-m", qty: 1, shippedQty: 1 },
      { skuId: "sku-pace-tee-charcoal-l", qty: 1 },
    ]); // our line closed, open line is another colour
    await addOrder("ENZ-900008", [
      { skuId: "sku-base-layer-ember-m", qty: 1 },
      { skuId: "sku-pace-tee-charcoal-m", qty: 1 },
    ]); // style and colour only on different lines
    await addOrder("ENZ-900009", [{ skuId: "sku-pace-tee-ember", qty: 1 }]); // unparseable SKU
    form();
    await pickOption("Made for", "Customer order");
    expect((await options("Customer order")).sort()).toEqual(["ENZ-100239", "ENZ-100245", "ENZ-900004"]);
  });

  it("refuses a to-order run when no customer order is open for this style and colour", async () => {
    await orderRepo.update("ord-seed-10", { lines: [{ skuId: "sku-pace-tee-ember-xxl", qty: 1, unitPrice: 2499, reservedQty: 0, shippedQty: 1, cancelledQty: 0, returnedQty: 0 }] });
    await orderRepo.update("ord-seed-16", { lines: [{ skuId: "sku-pace-tee-ember-xxl", qty: 2, unitPrice: 2299, reservedQty: 0, shippedQty: 0, cancelledQty: 2, returnedQty: 0 }] });
    form();
    await pickOption("Made for", "Customer order");
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Customer order" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    expect(await screen.findByText("Choose the customer order this is made for.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(await saved()).toBeUndefined();
  });

  it("switching back to Stock hides the picker and stores no salesOrderId", async () => {
    form();
    await pickOption("Made for", "Customer order");
    await pickOption("Customer order", "ENZ-100245");
    await pickOption("Made for", "Stock");
    expect(screen.queryByRole("combobox", { name: "Customer order" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await saved())!;
    expect(made.supply).toBe("to-stock");
    expect(made).not.toHaveProperty("salesOrderId");
    expect(made.history.map((h) => h.text).join(" ")).not.toMatch(/made to order/);
  });

  it("clears a stale refusal when Made for changes", async () => {
    form();
    await pickOption("Made for", "Customer order");
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    expect(await screen.findByText("Choose the customer order this is made for.")).toBeInTheDocument();
    await pickOption("Made for", "Stock");
    expect(screen.queryByText("Choose the customer order this is made for.")).toBeNull();
  });
});

describe("E16.11 AC3/AC5: submit, refusals, storage", () => {
  it("shows the domain refusal for an alternate-list date out of order and stores nothing", async () => {
    await withAlternate();
    form();
    await pickOption("Stage list", /^Embroidered/);
    fireEvent.change(screen.getByLabelText("Embroidery"), { target: { value: "2026-12-30" } });
    expect(await screen.findAllByText("Embroidery cannot be after stitch.")).not.toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    await waitFor(() => expect(screen.getAllByText("Embroidery cannot be after stitch.")).toHaveLength(2));
    expect(push).not.toHaveBeenCalled();
    expect(await saved()).toBeUndefined();
  });

  it("creates exactly once on a triple click with the alternate list and Stock", async () => {
    await withAlternate();
    form();
    await pickOption("Stage list", /^Embroidered/);
    const save = screen.getByRole("button", { name: "Plan production" });
    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const mine = (await productionOrderRepo.list({ pageSize: 100 })).items.filter((o) => o.poLineId === L222);
    expect(mine).toHaveLength(1);
    expect(mine[0].stages?.find((s) => s.name === "embroidery")?.mode).toBe("job-work");
    expect(mine[0].supply).toBe("to-stock");
    expect(Object.keys(mine[0].plan).sort()).toEqual(["cut", "embroidery", "stitch", "finish", "pack", "final", "exFactory"].sort());
  });

  it("legacy path: a style with no stage list stores the standard stages, to stock", async () => {
    form();
    await screen.findByRole("combobox", { name: "Stage list" });
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await saved())!;
    expect(made.stages?.map((s) => s.name)).toEqual(STANDARD);
    expect(made.stages?.every((s) => s.mode === "in-house")).toBe(true);
    expect(made.supply).toBe("to-stock");
    expect(made).not.toHaveProperty("salesOrderId");
    expect(Object.keys(made.plan).sort()).toEqual([...STANDARD, "final", "exFactory"].sort());
  });

  it("Standard path on a style that has an alternate stores the standard stages and no alternate dates", async () => {
    await withAlternate();
    form();
    await pickOption("Made for", "Customer order");
    await pickOption("Customer order", "ENZ-100239");
    fireEvent.click(screen.getByRole("button", { name: "Plan production" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await saved())!;
    expect(made.stages?.map((s) => s.name)).toEqual(STANDARD);
    expect(made.plan).not.toHaveProperty("embroidery");
    expect(made.supply).toBe("to-order");
    expect(made.salesOrderId).toBe("ord-seed-10");
  });
});
