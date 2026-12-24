import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Button } from "@enzi/ui";
import { resetAll } from "@/src/data/local-store";
import { AppProviders, useResetDemoData } from "@/src/data/providers";
import hierarchy from "@/src/data/seed/stock/hierarchy.json";
import { savedListRepo } from "@/src/data/saved-lists";
import { SESSION_KEY } from "@/src/data/session";
import { departmentRepo } from "../product-setup/data";
import { styleRepo } from "./data";
import { StylesList } from "./styles-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const STORE_KEY = "enzi:v1:saved-lists";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  resetAll();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
});

function ResetButton() {
  const reset = useResetDemoData();
  return <Button onClick={reset}>Reset demo</Button>;
}

let total = 0;
async function open(withReset = false) {
  total = (await styleRepo.list({ pageSize: 10_000 })).items.length;
  const view = render(
    <AppProviders>
      {withReset && <ResetButton />}
      <StylesList />
    </AppProviders>,
  );
  await screen.findByRole("button", { name: "Save this list" });
  await screen.findByText("Pace Tee");
  return view;
}
async function menuItems(): Promise<string[]> {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Saved lists" }), { key: "Enter" });
  const items = (await screen.findAllByRole("menuitem")).map((m) => m.textContent ?? "");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  return items;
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
async function pick(label: string, option: string | RegExp) {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
async function addColumn(label: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "Add column" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));
  await screen.findByRole("columnheader", { name: label });
}
const rows = async () => (await savedListRepo.list({ pageSize: 100 })).items;
const chip = (name: string) => screen.getByRole("radio", { name });
const shows = (n: number) => screen.findByText(`${n} of ${total} styles`);
const menDeps = hierarchy.departments.filter((d) => d.sectionId === "sec-apparel-men").map((d) => d.id);

describe("E5.6 AC2 save this list: name rules", () => {
  it("refuses an empty name and a whitespace-only name, and stores nothing", async () => {
    await open();
    await save("");
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("List name"), { target: { value: " \t  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();
    expect(await rows()).toHaveLength(0);
  });

  it("accepts a one-character name", async () => {
    await open();
    await save("A");
    await waitFor(async () => expect((await rows()).map((r) => r.name)).toEqual(["A"]));
  });

  it("accepts exactly 40 characters, also when padded with spaces (trimmed first)", async () => {
    await open();
    const forty = "x".repeat(40);
    await save(`   ${forty}   `);
    await waitFor(async () => expect((await rows()).map((r) => r.name)).toEqual([forty]));
  });

  it("refuses 41 characters and stores nothing", async () => {
    await open();
    await save("y".repeat(41));
    expect(await screen.findByText("Use 40 characters or fewer")).toBeInTheDocument();
    expect(await rows()).toHaveLength(0);
  });

  it("keeps category, division, section, department, field, value and added columns", async () => {
    await open();
    fireEvent.click(chip("Tops"));
    await pick("Division", "Apparel");
    await pick("Section", "Apparel · Men");
    await pick("Department", "Apparel · Men · Men tops");
    await pick("Field", "Fit");
    await pick("Value", "Oversized");
    await addColumn("Fabric");
    await save("Men tops");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect((await rows())[0]).toMatchObject({
      userId: "usr-sujith",
      screen: "styles",
      name: "Men tops",
      filters: { category: "tops", division: "div-apparel", section: "sec-apparel-men", department: "dep-men-tops", field: "fit", value: "Oversized", columns: ["fabric"] },
    });
  });
});

describe("E5.6 AC3 duplicates, apply and delete", () => {
  it('refuses " basics " when "Basics" exists for this user on this screen', async () => {
    await open();
    await save("Basics");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    await save(" basics ");
    expect(await screen.findByText("You already have a list with this name.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(1);
  });

  it("allows a name another user already used", async () => {
    await savedListRepo.create({ userId: "usr-neha", screen: "styles", name: "Basics", filters: {} });
    await open();
    await save("Basics");
    await waitFor(async () => expect((await rows()).filter((r) => r.userId === "usr-sujith")).toHaveLength(1));
    expect(screen.queryByText("You already have a list with this name.")).not.toBeInTheDocument();
  });

  it("allows a name this user used on another screen", async () => {
    await savedListRepo.create({ userId: "usr-sujith", screen: "suppliers", name: "Basics", filters: {} });
    await open();
    await save("Basics");
    await waitFor(async () => expect((await rows()).filter((r) => r.screen === "styles")).toHaveLength(1));
    expect(await menuItems()).toEqual(["Basics"]);
  });

  it("choosing a saved list sets every filter and the added columns", async () => {
    await savedListRepo.create({
      userId: "usr-sujith",
      screen: "styles",
      name: "Oversized men tops",
      filters: { category: "tops", division: "div-apparel", section: "sec-apparel-men", department: "dep-men-tops", field: "fit", value: "Oversized", columns: ["fabric", "gsm"] },
    });
    const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
    const want = styles.filter((s) => s.category === "tops" && s.departmentId === "dep-men-tops" && s.attributes?.fit === "Oversized");
    await open();
    await choose("Oversized men tops");
    expect(chip("Tops")).toBeChecked();
    expect(screen.getByLabelText("Division")).toHaveTextContent("Apparel");
    expect(screen.getByLabelText("Section")).toHaveTextContent("Apparel · Men");
    expect(screen.getByLabelText("Department")).toHaveTextContent("Apparel · Men · Men tops");
    expect(screen.getByLabelText("Field")).toHaveTextContent("Fit");
    expect(screen.getByLabelText("Value")).toHaveTextContent("Oversized");
    expect(await screen.findByRole("columnheader", { name: "Fabric" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Fabric weight (GSM)" })).toBeInTheDocument();
    expect(await shows(want.length)).toBeInTheDocument();
  });

  it("delete removes only the chosen list, without a confirm", async () => {
    await savedListRepo.create({ userId: "usr-sujith", screen: "styles", name: "Alpha", filters: { category: "tops" } });
    await savedListRepo.create({ userId: "usr-sujith", screen: "styles", name: "Beta", filters: { category: "bottoms" } });
    await open();
    await choose("Alpha");
    fireEvent.click(await screen.findByRole("button", { name: "Delete Alpha" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(async () => expect((await rows()).map((r) => r.name)).toEqual(["Beta"]));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Alpha" })).not.toBeInTheDocument());
    expect(await menuItems()).toEqual(["Beta"]);
  });
});

describe("E5.6 AC4 per user, reload and demo reset", () => {
  it("each user sees only their own lists", async () => {
    await savedListRepo.create({ userId: "usr-sujith", screen: "styles", name: "Sujith's", filters: {} });
    await savedListRepo.create({ userId: "usr-neha", screen: "styles", name: "Neha's", filters: {} });
    localStorage.setItem(SESSION_KEY, "usr-neha");
    await open();
    expect(await menuItems()).toEqual(["Neha's"]);
  });

  it("a list saved in one render is there after a reload (new render reading storage)", async () => {
    const first = await open();
    fireEvent.click(chip("Bottoms"));
    await addColumn("Fabric");
    await save("Bottoms");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    first.unmount();
    expect(localStorage.getItem(STORE_KEY)).toContain("Bottoms");

    await open();
    expect(chip("All")).toBeChecked();
    expect(screen.queryByRole("columnheader", { name: "Fabric" })).not.toBeInTheDocument();
    await choose("Bottoms");
    expect(chip("Bottoms")).toBeChecked();
    expect(await screen.findByRole("columnheader", { name: "Fabric" })).toBeInTheDocument();
  });

  it("the demo reset clears saved lists", async () => {
    await open(true);
    await save("Gone soon");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    await screen.findByRole("button", { name: "Saved lists" });
    fireEvent.click(screen.getByRole("button", { name: "Reset demo" }));
    expect(localStorage.getItem(STORE_KEY)).toBeNull();
    expect(await rows()).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Saved lists" })).not.toBeInTheDocument());
  });
});

describe("E5.6 AC5 gone values read as All", () => {
  it("a retired department reads as All while category, division, section and field still apply", async () => {
    await departmentRepo.update("dep-men-tops", { status: "retired" });
    await savedListRepo.create({
      userId: "usr-sujith",
      screen: "styles",
      name: "Old",
      filters: { category: "all", division: "div-apparel", section: "sec-apparel-men", department: "dep-men-tops", field: "fit", value: "Relaxed", columns: [] },
    });
    const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
    const want = styles.filter((s) => menDeps.includes(s.departmentId ?? "") && s.attributes?.fit === "Relaxed");
    expect(want.length).toBeGreaterThan(1);
    await open();
    await choose("Old");
    expect(screen.getByLabelText("Department")).toHaveTextContent("All");
    expect(screen.getByLabelText("Division")).toHaveTextContent("Apparel");
    expect(screen.getByLabelText("Section")).toHaveTextContent("Apparel · Men");
    expect(screen.getByLabelText("Field")).toHaveTextContent("Fit");
    expect(await shows(want.length)).toBeInTheDocument();
  });

  it("a department id that no longer exists and an unknown field read as All; the category still applies", async () => {
    await savedListRepo.create({
      userId: "usr-sujith",
      screen: "styles",
      name: "Ghost",
      filters: { category: "accessories", division: "all", section: "all", department: "dep-deleted", field: "gone", value: "x", columns: ["gone", "fabric"] },
    });
    const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
    await open();
    await choose("Ghost");
    expect(chip("Accessories")).toBeChecked();
    expect(screen.getByLabelText("Department")).toHaveTextContent("All");
    expect(screen.getByLabelText("Field")).toHaveTextContent("All");
    expect(screen.queryByLabelText("Value")).not.toBeInTheDocument();
    expect(await screen.findByRole("columnheader", { name: "Fabric" })).toBeInTheDocument();
    expect(await shows(styles.filter((s) => s.category === "accessories").length)).toBeInTheDocument();
  });

  it("a saved department that is still active is applied as saved (only gone or retired falls back)", async () => {
    await savedListRepo.create({ userId: "usr-sujith", screen: "styles", name: "Live", filters: { department: "dep-men-tops" } });
    await open();
    await choose("Live");
    expect(screen.getByLabelText("Department")).toHaveTextContent("Apparel · Men · Men tops");
  });
});

describe("E5.6 AC6 store", () => {
  it("starts empty with no seed and no menu", async () => {
    expect(await rows()).toHaveLength(0);
    await open();
    expect(screen.queryByRole("button", { name: "Saved lists" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Delete / })).not.toBeInTheDocument();
  });

  it("persists under the v1 key with userId, screen, name and filters", async () => {
    await open();
    await save("Shape");
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    const stored = JSON.parse(localStorage.getItem(STORE_KEY)!) as Record<string, unknown>[];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ userId: "usr-sujith", screen: "styles", name: "Shape" });
    expect(typeof stored[0].filters).toBe("object");
  });
});

describe("E5.6 AC7 ListScreen keeps labels and caption", () => {
  it("shows the same title, actions, filter labels and N of M caption", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Styles and sizes" })).toBeInTheDocument();
    expect(screen.getByText("Every style we sell, with its colours and sizes. Each colour in each size is one SKU.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tax master" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Category" })).toBeInTheDocument();
    for (const label of ["Division", "Section", "Department", "Field"]) expect(screen.getByLabelText(label)).toHaveTextContent("All");
    expect(screen.getByRole("button", { name: "Add column" })).toBeInTheDocument();
    expect(await shows(total)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(
      expect.arrayContaining(["Style", "Code", "Division", "Section", "Department", "Category", "Colours", "SKUs", "MRP", "Launch", "Status"]),
    );
    fireEvent.click(chip("Accessories"));
    const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
    expect(await shows(styles.filter((s) => s.category === "accessories").length)).toBeInTheDocument();
  });
});
