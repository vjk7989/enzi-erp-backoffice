import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { savedListRepo } from "@/src/data/saved-lists";
import { SESSION_KEY } from "@/src/data/session";
import { departmentRepo } from "../product-setup/data";
import { StylesList } from "./styles-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  resetAll();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
});

async function open() {
  const view = render(
    <AppProviders>
      <StylesList />
    </AppProviders>,
  );
  await screen.findByRole("button", { name: "Save this list" });
  await screen.findByText("Pace Tee");
  return view;
}
async function choose(list: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Saved lists" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: list }));
}
async function save(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Save this list" }));
  fireEvent.change(await screen.findByLabelText("List name"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
const rows = async () => (await savedListRepo.list({ pageSize: 100 })).items;
const chip = (name: string) => screen.getByRole("radio", { name });

describe("saved lists on the styles list", () => {
  it("saves the filters, restores them after a reload and deletes the list", async () => {
    const first = await open();
    fireEvent.click(chip("Accessories"));
    await save("  Caps  ");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect((await rows())[0]).toMatchObject({ userId: "usr-sujith", screen: "styles", name: "Caps", filters: { category: "accessories", division: "all", columns: [] } });
    first.unmount();

    await open();
    expect(chip("All")).toBeChecked();
    await choose("Caps");
    expect(chip("Accessories")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Delete Caps" }));
    await waitFor(async () => expect(await rows()).toHaveLength(0));
  });

  it("refuses an empty, long or repeated name", async () => {
    await open();
    await save("   ");
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("List name"), { target: { value: "x".repeat(41) } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Use 40 characters or fewer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    await save("Caps");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    await save("CAPS");
    expect(await screen.findByText("You already have a list with this name.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(1);
  });

  it("shows a user only their own lists", async () => {
    await savedListRepo.create({ userId: "usr-neha", screen: "styles", name: "Neha's", filters: {} });
    await open();
    expect(screen.queryByRole("button", { name: "Saved lists" })).not.toBeInTheDocument();
  });

  it("reads a retired department and an unknown field as All", async () => {
    await departmentRepo.update("dep-men-tops", { status: "retired" });
    await savedListRepo.create({
      userId: "usr-sujith",
      screen: "styles",
      name: "Old",
      filters: { category: "all", division: "all", section: "all", department: "dep-men-tops", field: "gone", value: "x", columns: ["gone"] },
    });
    await open();
    const total = (await screen.findByText(/\d+ of \d+ styles/)).textContent!.match(/of (\d+)/)![1];
    await choose("Old");
    expect(screen.getByLabelText("Department")).toHaveTextContent("All");
    expect(screen.getByLabelText("Field")).toHaveTextContent("All");
    expect(screen.getByText(`${total} of ${total} styles`)).toBeInTheDocument();
  });
});
