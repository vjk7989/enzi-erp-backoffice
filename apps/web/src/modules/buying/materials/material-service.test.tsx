import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";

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

const pick = async (trigger: HTMLElement, option: string | RegExp) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" });
};
const asService = async (name: string) => {
  render(<MaterialForm />, { wrapper: AppProviders });
  fireEvent.change(screen.getByLabelText("Material name"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "SVC-TEST" } });
  await pick(screen.getByRole("combobox", { name: "Kind" }), "service");
  await screen.findByRole("combobox", { name: "Expense account" });
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save material" }));

describe("service material", () => {
  it("shows the Expense account only for a service", async () => {
    render(<MaterialForm />, { wrapper: AppProviders });
    expect(screen.queryByRole("combobox", { name: "Expense account" })).not.toBeInTheDocument();
    await pick(screen.getByRole("combobox", { name: "Kind" }), "service");
    expect(await screen.findByRole("combobox", { name: "Expense account" })).toBeInTheDocument();
  });

  it("a service without an account is refused with the sentence", async () => {
    await asService("Test shoot");
    save();
    expect(await screen.findByText("Choose the account this service is charged to.")).toBeInTheDocument();
    expect((await materialRepo.list({ pageSize: 500 })).items.some((m) => m.code === "SVC-TEST")).toBe(false);
  });

  it("lists operating-expense accounts as code · name and saves with 6410", async () => {
    await asService("Test shoot");
    await pick(screen.getByRole("combobox", { name: "Expense account" }), /^6410 · /);
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    const saved = (await materialRepo.list({ pageSize: 500 })).items.find((m) => m.code === "SVC-TEST")!;
    expect(saved).toMatchObject({ kind: "service", expenseAccount: "6410" });
  });

  it("does not offer a heading or a non-expense account", async () => {
    await asService("Test shoot");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Expense account" }), { key: "Enter" });
    await screen.findByRole("option", { name: /^6410 · / });
    const options = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(options).toContain("6410 · Marketing");
    expect(options.some((o) => o.startsWith("6300 ") || o.startsWith("6400 ") || o.startsWith("1100 "))).toBe(false);
  });
});
