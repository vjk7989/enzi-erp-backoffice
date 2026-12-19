import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Account } from "@enzi/domain/finance/chart";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { accountRepo } from "../../money/chart/data";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";
import { MaterialsList } from "./materials-list";

/* Edge cases for E14.2 AC 1 (R1): the expense account on a service material. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => {
  resetAll();
  push.mockClear();
});

const R1 = "Choose the account this service is charged to.";
const pick = async (trigger: HTMLElement, option: string | RegExp) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" });
};
const kindBox = () => screen.getByRole("combobox", { name: "Kind" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save material" }));
const byCode = async (code: string) => (await materialRepo.list({ pageSize: 500 })).items.find((m) => m.code === code);
const newMaterial = (name: string, code: string) => {
  render(<MaterialForm />, { wrapper: AppProviders });
  fireEvent.change(screen.getByLabelText("Material name"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: code } });
};
const account = (over: Partial<Account> & Pick<Account, "id" | "code" | "name" | "status">): Omit<Account, "id" | "createdAt" | "updatedAt"> & { id: string } => ({
  type: "expense",
  subType: "operating-expense",
  parentId: "acc-6400",
  ...over,
});

describe("edge: switching the kind", () => {
  it("Service then back to Fabric hides the account, does not require it, and saves without one", async () => {
    newMaterial("Edge jersey", "FAB-EDGE");
    await pick(kindBox(), "service");
    await screen.findByRole("combobox", { name: "Expense account" });
    await pick(kindBox(), "fabric");
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Expense account" })).not.toBeInTheDocument());
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect(screen.queryByText(R1)).not.toBeInTheDocument();
    const saved = (await byCode("FAB-EDGE"))!;
    expect(saved.kind).toBe("fabric");
    expect(saved.expenseAccount).toBeUndefined();
  });

  it("an account picked while Service is not stored when the kind ends as Fabric", async () => {
    newMaterial("Edge jersey", "FAB-EDGE2");
    await pick(kindBox(), "service");
    await pick(screen.getByRole("combobox", { name: "Expense account" }), /^6410 · /);
    await pick(kindBox(), "fabric");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect((await byCode("FAB-EDGE2"))!.expenseAccount).toBeUndefined();
  });
});

describe("edge: editing a seeded service", () => {
  it("shows its account and keeps it on save", async () => {
    render(<MaterialForm id="mat-svc-courier" />, { wrapper: AppProviders });
    const box = await screen.findByRole("combobox", { name: "Expense account" });
    await waitFor(() => expect(box).toHaveTextContent("6420 · Shipping and courier"));
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect((await materialRepo.get("mat-svc-courier"))!).toMatchObject({ kind: "service", expenseAccount: "6420" });
  });

  it("can move to another account", async () => {
    render(<MaterialForm id="mat-svc-photo-day" />, { wrapper: AppProviders });
    await pick(await screen.findByRole("combobox", { name: "Expense account" }), /^6420 · /);
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect((await materialRepo.get("mat-svc-photo-day"))!.expenseAccount).toBe("6420");
  });

  it("changing a service to Packaging clears the stored account", async () => {
    render(<MaterialForm id="mat-svc-pack-design" />, { wrapper: AppProviders });
    await screen.findByRole("combobox", { name: "Expense account" });
    await pick(kindBox(), "packaging");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    const stored = (await materialRepo.get("mat-svc-pack-design"))!;
    expect(stored.kind).toBe("packaging");
    expect(stored.expenseAccount).toBeUndefined();
  });

  it("a stored service without an account is refused on save until one is chosen", async () => {
    await materialRepo.createWithId("mat-svc-edge", { kind: "service", code: "SVC-EDGE", name: "Edge retouching", uom: "pcs", needsSample: false });
    render(<MaterialForm id="mat-svc-edge" />, { wrapper: AppProviders });
    await screen.findByRole("combobox", { name: "Expense account" });
    save();
    expect(await screen.findByText(R1)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await materialRepo.get("mat-svc-edge"))!.expenseAccount).toBeUndefined();
  });
});

describe("edge: which accounts are offered", () => {
  it("a retired operating-expense account is not offered; an active one the founder added is", async () => {
    await accountRepo.createWithId("acc-6430", account({ id: "acc-6430", code: "6430", name: "Old agency fees", status: "retired" }));
    await accountRepo.createWithId("acc-6440", account({ id: "acc-6440", code: "6440", name: "Studio hire", status: "active" }));
    newMaterial("Edge shoot", "SVC-EDGE3");
    await pick(kindBox(), "service");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Expense account" }), { key: "Enter" });
    await screen.findByRole("option", { name: "6440 · Studio hire" });
    const options = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(options.some((o) => o.startsWith("6430 "))).toBe(false);
  });

  it("offers no cost-of-sales, price-variance or exchange-loss account (expense type, wrong sub-type)", async () => {
    newMaterial("Edge shoot", "SVC-EDGE4");
    await pick(kindBox(), "service");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Expense account" }), { key: "Enter" });
    await screen.findByRole("option", { name: /^6410 · / });
    const codes = screen.getAllByRole("option").map((o) => (o.textContent ?? "").slice(0, 4));
    for (const bad of ["5000", "5100", "5300", "6900"]) expect(codes).not.toContain(bad);
    expect(codes).toEqual(expect.arrayContaining(["6310", "6330", "6410", "6420", "6500"]));
  });
});

describe("edge: the list", () => {
  it("shows kind service for a seeded service", async () => {
    render(<MaterialsList />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("Search the table"), { target: { value: "SVC-COURIER" } });
    const row = (await screen.findByText("SVC-COURIER")).closest("tr")!;
    expect(within(row).getByText("service")).toBeInTheDocument();
  });
});
