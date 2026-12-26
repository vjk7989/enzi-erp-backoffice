import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { poRepo } from "./data";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// These screens load several repositories; give a cold first render room under a busy runner.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const pick = async (combo: HTMLElement, option: RegExp) => {
  fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const combo = (name: string) => screen.getByRole("combobox", { name });
const created = async () => (await poRepo.list({ pageSize: 500 })).items.filter((p) => !seed.some((s) => s.id === p.id));
const totalOf = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!;

async function fillNewOrder() {
  await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Shree Textiles Surat/);
  await pick(combo("Deliver to"), /^Kavya Apparels Tiruppur/);
  await pick(combo("Material, line 1"), /FAB-JER-EMB/);
  fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "300" } });
  fireEvent.change(screen.getByLabelText("Due date, line 1"), { target: { value: "2026-12-30" } });
}

describe("PO form: save draft vs save and send", () => {
  it("Save draft creates a draft with a history line and opens it", async () => {
    renderAs(<PurchaseOrderForm />);
    await fillNewOrder();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [po] = await created();
    expect(po.status).toBe("draft");
    expect(po.number).toMatch(/^PO-IN-\d{6}$/);
    expect(seed.some((s) => s.number === po.number)).toBe(false);
    expect(po.lines[0]).toMatchObject({ materialId: "mat-jer-ember", qty: 100, rate: 300, receivedQty: 0, invoicedQty: 0 });
    expect(po.history.map((h) => h.text)).toEqual(["Created the order"]);
    expect(toast).toHaveBeenCalledWith(`${po.number} saved as a draft.`);
    expect(push).toHaveBeenCalledWith(`/buying/purchase-orders/view?id=${po.id}`);
  });

  it("Save and send creates the order already sent, with both history lines", async () => {
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillNewOrder();
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [po] = await created();
    expect(po.status).toBe("sent");
    expect(po.ownerId).toBe("usr-aditi");
    expect(po.history.map((h) => h.text)).toEqual(["Sent to the supplier", "Created the order"]);
    expect(toast).toHaveBeenCalledWith(`${po.number} sent to Shree Textiles Surat.`);
  });

  it("a failed save sends nothing and creates nothing", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect(await created()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("PO form: required fields and refused values", () => {
  it("a zero quantity is refused in plain words", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter a quantity above zero")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000219"))!.lines[0].qty).toBe(700);
  });

  it("a negative rate is refused and nothing is saved", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Rate, line 1"), { target: { value: "-5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect((await poRepo.get("po-in-000219"))!.lines[0].rate).toBe(282);
    expect(push).not.toHaveBeenCalled();
  });

  it("a negative charge is refused", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Freight"), { target: { value: "-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect((await poRepo.get("po-in-000219"))!.charges.freight).toBe(0);
  });

  it.each(["", "0"])("an exchange rate of %j is refused next to the field", async (value) => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Rate to rupees"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect(screen.getByLabelText("Rate to rupees")).toHaveAttribute("aria-invalid", "true");
    expect((await poRepo.get("po-in-000219"))!.fxRate).toBe(1);
  });

  it("a missing due date is refused", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Due date, line 1"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Choose a due date")).toBeInTheDocument();
  });
});

describe("PO form: lines", () => {
  it("removing the middle line removes that line, not the last", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: /Add a line/ }));
    fireEvent.click(screen.getByRole("button", { name: /Add a line/ }));
    fireEvent.change(screen.getByLabelText("Quantity, line 2"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Quantity, line 3"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Remove line 2/ }));
    expect(screen.getAllByLabelText(/^Quantity, line/).map((e) => (e as HTMLInputElement).value)).toEqual(["1", "3"]);
  });

  it("a new line starts empty with 5% tax and tolerance", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: /Add a line/ }));
    expect(screen.getByLabelText("Quantity, line 2")).toHaveValue("");
    expect(screen.getByLabelText("Tax percent, line 2")).toHaveValue("5");
    expect(screen.getByLabelText("Tolerance percent, line 2")).toHaveValue("5");
  });

  it("totals add every line and the charges", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /Add a line/ }));
    fireEvent.change(screen.getByLabelText("Quantity, line 2"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Rate, line 2"), { target: { value: "33.333" } });
    fireEvent.change(screen.getByLabelText("Tax percent, line 2"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Freight"), { target: { value: "50" } });
    expect(totalOf("Lines")).toHaveTextContent("₹1,100");
    expect(totalOf("Tax")).toHaveTextContent("₹62");
    expect(totalOf("Charges")).toHaveTextContent("₹50");
    expect(totalOf("Total")).toHaveTextContent("₹1,212");
    expect(screen.queryByText("In rupees")).not.toBeInTheDocument();
  });

  it("blank fields count as zero in the totals instead of showing NaN", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Quantity, line 1");
    expect(totalOf("Total")).toHaveTextContent("₹0");
    expect(document.body).not.toHaveTextContent("NaN");
  });
});

describe("PO form: currency and fx", () => {
  it("choosing a USD supplier fills currency, rate to rupees and terms, and shows rupees", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Bursa Dokuma Mills/);
    expect(combo("Currency")).toHaveTextContent("USD");
    expect(screen.getByLabelText("Rate to rupees")).toHaveValue("83.6");
    expect(screen.getByLabelText("Payment terms")).not.toHaveValue("");
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "10" } });
    expect(totalOf("Total")).toHaveTextContent("USD 1,050");
    expect(totalOf("In rupees")).toHaveTextContent("₹87,780");
  });

  it("changing currency back to INR sets the rate to 1 and hides the rupee row", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Currency" }), /^EUR$/);
    expect(screen.getByLabelText("Rate to rupees")).toHaveValue("90.4");
    await pick(combo("Currency"), /^INR$/);
    expect(screen.getByLabelText("Rate to rupees")).toHaveValue("1");
    expect(screen.queryByText("In rupees")).not.toBeInTheDocument();
  });
});

describe("PO form: unit conversion hint", () => {
  it("kg material with metres per kilo: 10 kg is about 46 m, no roll", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Material, line 1" }), /FAB-JER-EMB/);
    expect(combo("Unit, line 1")).toHaveTextContent("kg");
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "10" } });
    expect(screen.getByText(/^10 kg is about 46 m\./)).toBeInTheDocument();
    expect(screen.queryByText(/roll/)).not.toBeInTheDocument();
  });

  it("metre material with metres per roll: 120 m is about 2 roll", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Material, line 1" }), /FAB-TWL-SAG/);
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "120" } });
    expect(screen.getByText(/^120 m is about 2 roll\./)).toBeInTheDocument();
  });

  it("zero converts to zero", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Material, line 1" }), /FAB-JER-EMB/);
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "0" } });
    expect(screen.getByText(/^0 kg is about 0 m\./)).toBeInTheDocument();
  });

  it("a material with no conversion (pieces) shows the plain hint", async () => {
    renderAs(<PurchaseOrderForm />);
    await pick(await screen.findByRole("combobox", { name: "Material, line 1" }), /ZIP-MET-18/);
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "10" } });
    expect(screen.queryByText(/is about/)).not.toBeInTheDocument();
    expect(screen.getByText(/Tolerance is how much over the quantity we accept/)).toBeInTheDocument();
  });
});

describe("PO form: price edit permissions", () => {
  it("sourcing may edit every price field on a draft", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />, "usr-aditi");
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
    expect(screen.getByLabelText("Tax percent, line 1")).toBeEnabled();
    expect(screen.getByLabelText("Rate to rupees")).toBeEnabled();
    for (const k of ["Freight", "Insurance", "Duty", "Other"]) expect(screen.getByLabelText(k)).toBeEnabled();
  });

  it("after sending, sourcing sees every price field read-only, with the reason", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    expect(await screen.findByLabelText("Rate, line 1")).toBeDisabled();
    expect(screen.getByLabelText("Tax percent, line 1")).toBeDisabled();
    expect(screen.getByLabelText("Rate to rupees")).toBeDisabled();
    expect(combo("Currency")).toBeDisabled();
    for (const k of ["Freight", "Insurance", "Duty", "Other"]) expect(screen.getByLabelText(k)).toBeDisabled();
    expect(screen.getAllByText("Only the founder changes prices once an order is sent.").length).toBeGreaterThan(0);
    // quantities and dates stay open
    expect(screen.getByLabelText("Quantity, line 1")).toBeEnabled();
    expect(screen.getByLabelText("Due date, line 1")).toBeEnabled();
  });

  it("sourcing changing quantity on a sent order keeps the founder's price", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "900" } });
    await pick(screen.getByRole("combobox", { name: "Why is it changing?" }), /^Our need changed$/);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await poRepo.get("po-in-000218"))!;
    expect(saved.lines[0]).toMatchObject({ qty: 900, rate: 340, taxPct: 5 });
    // The new value is over the first approval threshold, so the change is logged and the order waits for approval.
    expect(saved.status).toBe("pending-approval");
    expect(saved.revision).toBe(1);
    expect(saved.amendments?.map((x) => [x.field, x.from, x.to])).toEqual([["Line 1 quantity", "800", "900"]]);
  });

  it("after sending, sourcing cannot change the price indirectly by picking another supplier", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi"); // INR order, rate to rupees 1
    await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Bursa Dokuma Mills/); // a USD supplier
    expect(combo("Currency")).toHaveTextContent("INR");
    expect(screen.getByLabelText("Rate to rupees")).toHaveValue("1");
  });

  it("the founder may edit price on a sent order", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />);
    expect(await screen.findByLabelText("Rate to rupees")).toBeEnabled();
    expect(combo("Currency")).toBeEnabled();
  });

  it.each([["usr-meera"], ["usr-kabir"], ["usr-farah"], ["usr-rajesh"]])("%s cannot open the form at all", async (user) => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />, user);
    expect(await screen.findByText("Only sourcing or the founder can raise or change purchase orders.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Rate, line 1")).not.toBeInTheDocument();
  });

  it.each([["po-in-000204", "received"], ["po-in-000221", "cancelled"]])("%s (%s) cannot be changed", async (id, status) => {
    renderAs(<PurchaseOrderForm id={id} />);
    expect(await screen.findByText(new RegExp(`is ${status}, so it can't be changed`))).toBeInTheDocument();
  });
});

describe("PO form: on-hold supplier", () => {
  it("is marked in the list and refused with the reason, and nothing is created", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Supplier" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("option", { name: "Padma Garments Dhaka · on hold" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Padma Garments Dhaka/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    expect(await screen.findByText(/Padma Garments Dhaka is on hold.*Release the hold before raising a new order\./)).toBeInTheDocument();
    expect(await created()).toHaveLength(0);
  });
});
