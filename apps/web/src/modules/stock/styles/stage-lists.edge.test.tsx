import type { Style } from "@enzi/domain/product/style";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { styleRepo } from "./data";
import { StyleDetail } from "./style-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/styles" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const perm = vi.hoisted(() => ({ manage: true }));
vi.mock("@enzi/domain/access", async (orig) => {
  const real = await orig<typeof import("@enzi/domain/access")>();
  return { ...real, can: vi.fn((u: Parameters<typeof real.can>[0], a: string) => (a === "style.manage" ? perm.manage : real.can(u, a))) };
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const byCode = (code: string) => seed.find((s) => s.code === code)!;
const ALT = { name: "With embroidery", stages: [{ name: "cut", mode: "in-house" as const }, { name: "embroidery", mode: "job-work" as const, minutes: 12 }, { name: "stitch", mode: "in-house" as const }] };

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  resetAll();
  perm.manage = true;
});

const open = async ({ withAlt = false, code = "pace-tee", patch }: { withAlt?: boolean; code?: string; patch?: Partial<Style> } = {}) => {
  const id = byCode(code).id;
  if (withAlt) await styleRepo.update(id, { altStages: ALT } as Partial<Style>);
  if (patch) await styleRepo.update(id, patch);
  ui(<StyleDetail id={id} />);
  await screen.findByRole("heading", { name: "Stages" });
};
const stored = async (code = "pace-tee") => (await styleRepo.get(byCode(code).id)) as Style;
const lines = async (code = "pace-tee") => (await activityRepo.list({ filters: { recordId: byCode(code).id }, pageSize: 100 })).items;
const edit = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Edit stage lists" }));
  return screen.findByRole("dialog");
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save stage lists" }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const names = (prefix = "") => screen.getAllByLabelText(new RegExp(`^${prefix}Stage \\d+ name$`)).map((i) => (i as HTMLInputElement).value);
/** Refused: the sentence shows, the dialog stays and nothing is written. */
const refused = async (sentence: string) => {
  expect(await screen.findByText(sentence)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect((await stored()).stages).toBeUndefined();
  expect(await lines()).toHaveLength(0);
};
const saved = async () => {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  return stored();
};
const NAME_RULE = "Stage names use lower-case letters, digits, spaces and hyphens, and start with a letter.";

describe("Stage lists: names (AC 3, R6)", () => {
  it("trims and lower-cases a name before storing it", async () => {
    await open();
    await edit();
    type("Stage 2 name", " Embroidery ");
    save();
    expect((await saved()).stages!.map((s) => s.name)).toEqual(["cut", "embroidery", "finish", "pack"]);
  });

  it.each([["empty", ""], ["spaces only", "   "]])("refuses an %s name with the domain sentence", async (_, value) => {
    await open();
    await edit();
    type("Stage 3 name", value);
    save();
    await refused(NAME_RULE);
  });

  it("catches a duplicate across case: Cut and cut", async () => {
    await open();
    await edit();
    type("Stage 1 name", "Cut");
    type("Stage 2 name", "cut");
    save();
    await refused("Cut is in the list twice.");
  });

  it.each(["final", "FINAL", "Final", " fInAl "])("refuses %j whatever its case", async (value) => {
    await open();
    await edit();
    type("Stage 4 name", value);
    save();
    await refused("final is kept for the final inspection; choose another name.");
  });

  // R6 reserves only "final"; the plan key "exFactory" is camelCase and cannot collide with a lower-cased stage name.
  it.each(["exFactory", "EXFACTORY"])("pins: %j is not reserved and is stored as exfactory", async (value) => {
    await open();
    await edit();
    type("Stage 4 name", value);
    save();
    expect((await saved()).stages![3]).toEqual({ name: "exfactory", mode: "in-house" });
  });

  it("refuses a name starting with a digit and one over 30 characters", async () => {
    await open();
    await edit();
    type("Stage 1 name", "1cut");
    save();
    await refused(NAME_RULE);
    type("Stage 1 name", `a${"b".repeat(29)}`); // 30: accepted
    type("Stage 2 name", `a${"b".repeat(30)}`); // 31: refused
    save();
    await refused(NAME_RULE);
  });
});

describe("Stage lists: order and limits (AC 2, AC 6)", () => {
  it("pins: Up is disabled on the first row and Down on the last row", async () => {
    await open();
    await edit();
    expect(screen.getByRole("button", { name: "Move stage 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move stage 1 down" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Move stage 4 up" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Move stage 4 down" })).toBeDisabled();
  });

  it("move up and move down change the stored order", async () => {
    await open();
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "Move stage 1 down" }));
    expect(names()).toEqual(["stitch", "cut", "finish", "pack"]);
    fireEvent.click(screen.getByRole("button", { name: "Move stage 4 up" }));
    expect(names()).toEqual(["stitch", "cut", "pack", "finish"]);
    save();
    expect((await saved()).stages!.map((s) => s.name)).toEqual(["stitch", "cut", "pack", "finish"]);
    expect(await screen.findByText("Standard: Stitch → Cut → Pack → Finish")).toBeInTheDocument();
  });

  it("a single row has both moves disabled", async () => {
    await open();
    await edit();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Remove stage 1" }));
    expect(names()).toEqual(["pack"]);
    expect(screen.getByRole("button", { name: "Move stage 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move stage 1 down" })).toBeDisabled();
  });

  it("pins: removing the last stage is allowed in the dialog, and Save refuses the empty list", async () => {
    await open();
    await edit();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Remove stage 1" }));
    expect(screen.queryByLabelText("Stage 1 name")).toBeNull();
    expect(screen.getByRole("button", { name: "Add stage" })).toBeEnabled();
    save();
    await refused("Add at least one stage.");
  });

  it("pins: an emptied alternate list is refused on Save", async () => {
    await open({ withAlt: true });
    await edit();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Remove Alternate stage 1" }));
    save();
    expect(await screen.findByText("Add at least one stage.")).toBeInTheDocument();
    expect((await stored()).altStages).toEqual(ALT);
  });

  it("Add stage is enabled at 9 stages and disabled at 10 (default list)", async () => {
    await open();
    await edit();
    const add = screen.getByRole("button", { name: "Add stage" });
    for (let i = 0; i < 5; i++) fireEvent.click(add);
    expect(names()).toHaveLength(9);
    expect(add).toBeEnabled();
    fireEvent.click(add);
    expect(names()).toHaveLength(10);
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(names()).toHaveLength(10);
  });

  it("Add alternate stage is enabled at 9 and disabled at 10, independent of the default list", async () => {
    await open({ withAlt: true });
    await edit();
    const add = screen.getByRole("button", { name: "Add alternate stage" });
    for (let i = 0; i < 6; i++) fireEvent.click(add);
    expect(names("Alternate ")).toHaveLength(9);
    expect(add).toBeEnabled();
    fireEvent.click(add);
    expect(names("Alternate ")).toHaveLength(10);
    expect(add).toBeDisabled();
    expect(names()).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Add stage" })).toBeEnabled();
  });

  it("10 named stages save; removing one re-enables Add", async () => {
    await open();
    await edit();
    const add = screen.getByRole("button", { name: "Add stage" });
    for (let i = 0; i < 6; i++) fireEvent.click(add);
    for (let n = 5; n <= 10; n++) type(`Stage ${n} name`, `step ${n}`);
    fireEvent.click(screen.getByRole("button", { name: "Remove stage 10" }));
    expect(add).toBeEnabled();
    fireEvent.click(add);
    type("Stage 10 name", "step 10");
    save();
    expect((await saved()).stages).toHaveLength(10);
  });
});

describe("Stage lists: minutes (R6)", () => {
  it.each([
    ["blank", "", undefined],
    ["spaces", "  ", undefined],
    ["a decimal", "1.5", 1.5],
    ["padded", " 7 ", 7],
  ])("accepts %s minutes", async (_, value, minutes) => {
    await open();
    await edit();
    type("Stage 1 standard minutes", value);
    type("Stage 2 name", "print"); // keep the list non-Standard so stages is stored
    save();
    const first = (await saved()).stages![0];
    expect(first).toEqual(minutes === undefined ? { name: "cut", mode: "in-house" } : { name: "cut", mode: "in-house", minutes });
  });

  it.each([["0", "0"], ["a negative", "-3"], ["text", "abc"], ["a comma decimal", "1,5"], ["Infinity", "Infinity"]])("refuses %s minutes", async (_, value) => {
    await open();
    await edit();
    type("Stage 1 standard minutes", value);
    save();
    await refused("Standard minutes for Cut must be above 0.");
  });

  it("minutes on a Standard-named list make it non-Standard, so stages is stored", async () => {
    await open();
    await edit();
    type("Stage 3 standard minutes", "4");
    save();
    expect((await saved()).stages).toEqual([
      { name: "cut", mode: "in-house" },
      { name: "stitch", mode: "in-house" },
      { name: "finish", mode: "in-house", minutes: 4 },
      { name: "pack", mode: "in-house" },
    ]);
  });

  it("clearing the minutes of a stored list back to Standard stores stages absent", async () => {
    await open({ patch: { stages: [{ name: "cut", mode: "in-house", minutes: 5 }, { name: "stitch", mode: "in-house" }, { name: "finish", mode: "in-house" }, { name: "pack", mode: "in-house" }] } as Partial<Style> });
    await edit();
    expect(screen.getByLabelText("Stage 1 standard minutes")).toHaveValue("5");
    type("Stage 1 standard minutes", "");
    save();
    expect((await saved()).stages).toBeUndefined();
  });

  it("job work on a Standard-named list is stored", async () => {
    await open();
    await edit();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Stage 2 done by" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Job work" }));
    save();
    expect((await saved()).stages![1]).toEqual({ name: "stitch", mode: "job-work" });
    expect(await screen.findByText("Standard: Cut → Stitch (job work) → Finish → Pack")).toBeInTheDocument();
  });
});

describe("Stage lists: alternate list (R7)", () => {
  it("accepts a 40-character name and refuses 41", async () => {
    await open({ withAlt: true });
    await edit();
    type("Alternate list name", "x".repeat(41));
    save();
    expect(await screen.findByText("Name the alternate list in 1 to 40 characters.")).toBeInTheDocument();
    expect((await stored()).altStages?.name).toBe("With embroidery");
    type("Alternate list name", "x".repeat(40));
    save();
    expect((await saved()).altStages?.name).toBe("x".repeat(40));
  });

  it("trims the alternate name before measuring and storing it", async () => {
    await open({ withAlt: true });
    await edit();
    type("Alternate list name", `  ${"y".repeat(40)}  `);
    save();
    expect((await saved()).altStages?.name).toBe("y".repeat(40));
  });

  it.each(["", "   "])("refuses an alternate name of %j", async (value) => {
    await open({ withAlt: true });
    await edit();
    type("Alternate list name", value);
    save();
    expect(await screen.findByText("Name the alternate list in 1 to 40 characters.")).toBeInTheDocument();
    expect(await lines()).toHaveLength(0);
  });

  it.each(["Standard", "STANDARD", "sTaNdArD", " standard "])("refuses the alternate name %j", async (value) => {
    await open({ withAlt: true });
    await edit();
    type("Alternate list name", value);
    save();
    expect(await screen.findByText("The alternate list needs a name other than Standard.")).toBeInTheDocument();
    expect((await stored()).altStages).toEqual(ALT);
    expect(await lines()).toHaveLength(0);
  });

  it("pins: toggling the alternate list off and on keeps its name and rows", async () => {
    await open({ withAlt: true });
    await edit();
    type("Alternate list name", "Embroidered");
    const toggle = screen.getByRole("checkbox", { name: "Alternate list" });
    fireEvent.click(toggle);
    expect(screen.queryByLabelText("Alternate list name")).toBeNull();
    expect(screen.queryByLabelText("Alternate Stage 1 name")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Alternate list name")).toHaveValue("Embroidered");
    expect(names("Alternate ")).toEqual(["cut", "embroidery", "stitch"]);
    save();
    expect((await saved()).altStages).toEqual({ ...ALT, name: "Embroidered" });
  });

  it("turning the alternate list on for a style without one starts from the default rows and needs a name", async () => {
    await open({ patch: { altStages: undefined } }); // the seed gives Pace Tee "With embroidery"
    await edit();
    expect(screen.getByRole("checkbox", { name: "Alternate list" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Alternate list" }));
    expect(screen.getByLabelText("Alternate list name")).toHaveValue("");
    expect(names("Alternate ")).toEqual(["cut", "stitch", "finish", "pack"]);
    save();
    await refused("Name the alternate list in 1 to 40 characters.");
    expect((await stored()).altStages).toBeUndefined();
  });

  it("alternate stage names are trimmed and lower-cased and duplicates refused there too", async () => {
    await open({ withAlt: true });
    await edit();
    type("Alternate Stage 3 name", " EMBROIDERY ");
    save();
    expect(await screen.findByText("Embroidery is in the list twice.")).toBeInTheDocument();
    type("Alternate Stage 3 name", " Pack ");
    save();
    expect((await saved()).altStages!.stages.map((s) => s.name)).toEqual(["cut", "embroidery", "pack"]);
  });

  it("Not now writes nothing and adds no activity line", async () => {
    await open({ withAlt: true });
    await edit();
    type("Stage 1 name", "spread");
    type("Alternate list name", "Changed");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await stored()).stages).toBeUndefined();
    expect((await stored()).altStages).toEqual(ALT);
    expect(await lines()).toHaveLength(0);
  });

  it("Escape writes nothing, and reopening starts from the stored lists", async () => {
    await open();
    const dialog = await edit();
    type("Stage 1 name", "spread");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lines()).toHaveLength(0);
    await edit();
    expect(names()).toEqual(["cut", "stitch", "finish", "pack"]);
  });
});

describe("Stage lists: saving and the card (AC 1, AC 4)", () => {
  it("pins: saving with no changes still writes one update and one activity line", async () => {
    await open({ withAlt: true });
    await edit();
    save();
    await saved();
    await waitFor(async () => expect(await lines()).toHaveLength(1));
    expect((await stored()).stages).toBeUndefined();
    expect((await stored()).altStages).toEqual(ALT);
  });

  it("a double click on Save writes one activity line", async () => {
    await open();
    await edit();
    save();
    const btn = screen.queryByRole("button", { name: "Save stage lists" });
    if (btn) fireEvent.click(btn);
    await saved();
    await new Promise((r) => setTimeout(r, 50));
    expect(await lines()).toHaveLength(1);
  });

  it("a style with no stages shows Standard only", async () => {
    await open({ code: "shift-hoodie" });
    expect(screen.getByText("Standard: Cut → Stitch → Finish → Pack")).toBeInTheDocument();
    expect(screen.getAllByText(/^[^:]+: .+ → /)).toHaveLength(1);
  });

  it("formats job work and decimal minutes in the card", async () => {
    await open({
      patch: { stages: [{ name: "cut", mode: "in-house", minutes: 1.5 }, { name: "print", mode: "job-work" }, { name: "stitch", mode: "job-work", minutes: 20 }] } as Partial<Style>,
    });
    expect(screen.getByText("Standard: Cut · 1.5 min → Print (job work) → Stitch (job work) · 20 min")).toBeInTheDocument();
  });

  it("uses the style's own name in the activity line", async () => {
    await open({ code: "shift-hoodie" });
    await edit();
    type("Stage 1 name", "spread");
    save();
    await saved();
    await waitFor(async () => expect(await lines("shift-hoodie")).toHaveLength(1));
    expect((await lines("shift-hoodie"))[0].text).toBe("Changed the stage lists of Shift Hoodie.");
    expect(await lines()).toHaveLength(0);
    expect((await stored("shift-hoodie")).stages![0].name).toBe("spread");
  });
});

describe("Stage lists: permissions and accessibility (AC 2, AC 5)", () => {
  it("without style.manage there is no button and no dialog", async () => {
    perm.manage = false;
    await open({ withAlt: true });
    expect(screen.queryByRole("button", { name: "Edit stage lists" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    // The card still shows both lists.
    expect(screen.getByText("Standard: Cut → Stitch → Finish → Pack")).toBeInTheDocument();
    expect(screen.getByText("With embroidery: Cut → Embroidery (job work) · 12 min → Stitch")).toBeInTheDocument();
  });

  it("the dialog has an accessible title", async () => {
    await open();
    await edit();
    expect(screen.getByRole("dialog", { name: "Edit stage lists" })).toBeInTheDocument();
  });

  it("every input has a unique label, none of them the style form's Name, Colour or Unit", async () => {
    await open({ withAlt: true });
    const dialog = await edit();
    const controls = [...dialog.querySelectorAll<HTMLElement>("input, button[role='combobox'], [role='checkbox'], textarea")].filter((el) => el.getAttribute("type") !== "hidden" && el.getAttribute("aria-hidden") !== "true");
    const label = (el: HTMLElement) => (el.getAttribute("aria-label") ?? [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent).join(" ")).trim();
    const labels = controls.map(label);
    expect(labels.length).toBeGreaterThanOrEqual(4 * 3 + 1 + 1 + 3 * 3);
    expect(labels.filter((l) => l === "")).toEqual([]);
    expect(new Set(labels).size).toBe(labels.length);
    for (const reserved of ["Name", "Colour", "Unit"]) expect(labels).not.toContain(reserved);
  });
});

describe("Stage lists: other style-detail cards unchanged (AC 5)", () => {
  it("still renders the header, facts, tech pack row and colour table", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Pace Tee" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit style" })).toBeInTheDocument();
    for (const fact of ["Status", "Category", "MRP", "Member price", "Launch", "Cost", "HSN", "SKUs", "Tech pack and cost"]) expect(screen.getByText(fact)).toBeInTheDocument();
    expect(screen.getByText(/colours × \d+ sizes/)).toBeInTheDocument();
  });
});
