// E32.1 edges: add, edit and switch on screen, name clashes, every role, full storage, the seed (epic E32 R2, AC 1, 2, 4).
import { USER_ROLES } from "@enzi/domain";
import { DefectTypeSchema, type DefectType } from "@enzi/domain/production/defect-type";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import seed from "@/src/data/seed/making/defect-types.json";
import users from "@/src/data/seed/users.json";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";

import { ALL, defectTypeRepo, saveDefectType } from "./data";
import { DefectTypeList } from "./list";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const KEY = "enzi:v1:defect-types";
const FULL = /storage is full/;
const HEM = "def-uneven-hem";

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.restoreAllMocks());

const rows = async () => (await defectTypeRepo.list(ALL)).items;
const one = async (id: string) => (await defectTypeRepo.get(id))!;
const fields = ({ name, group, class: cls, active }: DefectType) => ({ name, group, class: cls, active });
const button = (name: string) => screen.findByRole("button", { name });
const dialog = async (opener: string) => {
  fireEvent.click(await button(opener));
  return within(await screen.findByRole("dialog"));
};
const pick = (box: HTMLElement, option: string) => {
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
/** From now on the browser refuses to store defect types. */
const fillStorage = () => {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k === KEY) throw new DOMException("full", "QuotaExceededError");
    real.call(this, k, v);
  });
};

describe("the seed", () => {
  it("has 14 valid types in use, with unique ids and names, among them the five the demo inspections describe", () => {
    const stamp = "2026-01-01T00:00:00.000Z";
    const parsed = seed.map((r) => DefectTypeSchema.parse({ ...r, createdAt: stamp, updatedAt: stamp }));
    const names = parsed.map((r) => r.name.trim().toLowerCase());
    expect(parsed).toHaveLength(14);
    expect(new Set(names).size).toBe(14);
    expect(new Set(parsed.map((r) => r.id)).size).toBe(14);
    expect(parsed.every((r) => r.active)).toBe(true);
    expect(names).toEqual(expect.arrayContaining(["loose thread", "shade difference", "skipped stitch", "needle fragment", "uneven hem"]));
  });
});

describe("adding and editing (AC 1, 2)", () => {
  it("adds a trimmed type in use, once, even on a double click", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Add defect type");
    fireEvent.change(d.getByLabelText("Name"), { target: { value: "  Pilling " } });
    pick(d.getByRole("combobox", { name: "Group" }), "Fabric");
    pick(d.getByRole("combobox", { name: "Usual class" }), "Critical");
    const save = d.getByRole("button", { name: "Save" });
    fireEvent.click(save);
    fireEvent.click(save);
    await button("Edit Pilling");
    const added = (await rows()).filter((t) => !seed.some((s) => s.id === t.id));
    expect(added.map(fields)).toEqual([{ name: "Pilling", group: "fabric", class: "critical", active: true }]);
  });

  it("an empty form names each missing field and saves nothing", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Add defect type");
    fireEvent.change(d.getByLabelText("Name"), { target: { value: "   " } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    for (const text of ["Enter a name", "Pick a group", "Pick a class"]) expect(await d.findByText(text)).toBeInTheDocument();
    expect(await rows()).toHaveLength(14);
  });

  it("editing a switched-off type saves the change and leaves it switched off", async () => {
    await defectTypeRepo.update(HEM, { active: false });
    renderAs(<DefectTypeList />, "usr-sujith");
    const d = await dialog("Edit Uneven hem");
    fireEvent.change(d.getByLabelText("Name"), { target: { value: "UNEVEN HEM" } });
    pick(d.getByRole("combobox", { name: "Usual class" }), "Major");
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    await button("Switch on UNEVEN HEM");
    expect(fields(await one(HEM))).toEqual({ name: "UNEVEN HEM", group: "stitching", class: "major", active: false });
  });

  it("a switched-off type's name still blocks a new one", async () => {
    await defectTypeRepo.update(HEM, { active: false });
    const r = await saveDefectType({ name: " uneven HEM ", group: "fabric", class: "minor", active: true }, { role: "qc" });
    expect(r).toEqual({ ok: false, error: "There is already a defect type called Uneven hem." });
    expect(await rows()).toHaveLength(14);
  });
});

describe("switching off and on (AC 1, 3)", () => {
  it("changes only that type's state, keeps it on the list and offers no delete", async () => {
    const before = (await rows()).map(fields);
    renderAs(<DefectTypeList />, "usr-meera");
    fireEvent.click(await button("Switch off Uneven hem"));
    await button("Switch on Uneven hem");
    expect((await rows()).map(fields)).toEqual(before.map((t) => (t.name === "Uneven hem" ? { ...t, active: false } : t)));
    expect(within(screen.getByText("Uneven hem").closest("tr")!).getByText("Switched off")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete|remove/i })).toBeNull();
    fireEvent.click(await button("Switch on Uneven hem"));
    await button("Switch off Uneven hem");
    expect((await rows()).map(fields)).toEqual(before);
  });
});

describe("finding a type", () => {
  it("the group filter and the search narrow the list", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    await screen.findByText("Uneven hem");
    pick(screen.getByRole("combobox", { name: "Group" }), "Shade");
    await waitFor(() => expect(screen.queryByText("Uneven hem")).toBeNull());
    expect(screen.getByText("Shade difference")).toBeInTheDocument();
    pick(screen.getByRole("combobox", { name: "Group" }), "All groups");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "needle" } });
    await waitFor(() => expect(screen.queryByText("Uneven hem")).toBeNull());
    expect(screen.getByText("Needle fragment")).toBeInTheDocument();
  });
});

describe("who may change the list (AC 4)", () => {
  it("the seed users cover every role", () => {
    expect(new Set(users.map((u) => u.role))).toEqual(new Set(USER_ROLES));
  });

  it.each(users.map((u) => [u.role, u.id]))("%s sees the list, with buttons only for quality and the founder", async (role, id) => {
    renderAs(<DefectTypeList />, id);
    expect(await screen.findByText("Needle fragment")).toBeInTheDocument();
    const buttons = screen.queryAllByRole("button", { name: /^(Add|Edit|Switch) / });
    expect(buttons).toHaveLength(role === "qc" || role === "founder" ? 29 : 0);
  });

  it("a save by another role is refused in the data layer and changes nothing", async () => {
    const before = await rows();
    const input = { ...fields(await one(HEM)), active: false };
    const error = "Only quality control or the founder can change defect types.";
    expect(await saveDefectType(input, { role: "sourcing" }, HEM)).toEqual({ ok: false, error });
    expect(await rows()).toEqual(before);
  });
});

describe("full browser storage", () => {
  it("the dialog stays open with the sentence and nothing changes", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    fireEvent.change(d.getByLabelText("Name"), { target: { value: "Crooked hem" } });
    fillStorage();
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    expect(await d.findByRole("alert")).toHaveTextContent(FULL);
    expect(d.getByLabelText("Name")).toHaveValue("Crooked hem");
    expect((await one(HEM)).name).toBe("Uneven hem");
    expect(toast).not.toHaveBeenCalled();
  });

  it("switching off says the sentence and the type stays in use", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const off = await button("Switch off Uneven hem");
    fillStorage();
    fireEvent.click(off);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(FULL)));
    expect(toast).toHaveBeenCalledTimes(1);
    expect((await one(HEM)).active).toBe(true);
    expect(screen.getByRole("button", { name: "Switch off Uneven hem" })).toBeInTheDocument();
  });
});

// This tab shows what it loaded; `elsewhere` is another tab saving to the same browser storage meanwhile.
describe("two tabs do not undo each other (E38.6, R6)", () => {
  const elsewhere = (change: Partial<ReturnType<typeof fields>>, id = HEM) => defectTypeRepo.update(id, change);
  const rename = (d: Awaited<ReturnType<typeof dialog>>, name: string) => {
    fireEvent.change(d.getByLabelText("Name"), { target: { value: name } });
    fireEvent.click(d.getByRole("button", { name: "Save" }));
  };
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  it("renamed there, switched off here: the new name stays and the type is off (AC 1)", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const off = await button("Switch off Uneven hem");
    await elsewhere({ name: "Wavy hem" });
    fireEvent.click(off);
    await button("Switch on Wavy hem");
    expect(fields(await one(HEM))).toEqual({ ...fields(seed.find((s) => s.id === HEM) as DefectType), name: "Wavy hem", active: false });
    expect(toast).toHaveBeenCalledWith("Wavy hem is switched off.");
  });

  it("switched off, regrouped and reclassed there, renamed here: only the name changes (AC 2)", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    await elsewhere({ active: false, group: "fabric", class: "critical" });
    rename(d, "Crooked hem");
    await closed();
    expect(fields(await one(HEM))).toEqual({ name: "Crooked hem", group: "fabric", class: "critical", active: false });
  });

  it("a new class picked here keeps the name saved there", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    await elsewhere({ name: "Wavy hem" });
    pick(d.getByRole("combobox", { name: "Usual class" }), "Critical");
    fireEvent.click(d.getByRole("button", { name: "Save" }));
    await closed();
    expect(await one(HEM)).toMatchObject({ name: "Wavy hem", class: "critical" });
  });

  it("a name another type was given there is refused, the dialog stays open, and a free name then saves (AC 3)", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    const other = seed.find((s) => s.id !== HEM)!.id;
    await elsewhere({ name: "Crooked hem" }, other);
    const before = await rows();
    rename(d, " crooked HEM ");
    expect(await d.findByRole("alert")).toHaveTextContent("There is already a defect type called Crooked hem.");
    expect(await rows()).toEqual(before);
    rename(d, "Wavy hem");
    await closed();
    expect((await one(HEM)).name).toBe("Wavy hem");
    expect((await one(other)).name).toBe("Crooked hem");
  });

  it("the same type given the same name in both tabs is no clash with itself", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    await elsewhere({ name: "Crooked hem", active: false });
    rename(d, "Crooked hem");
    await closed();
    expect(await one(HEM)).toMatchObject({ name: "Crooked hem", active: false });
  });

  it("saving with nothing changed, spaces around the name aside, closes, writes nothing and keeps the other tab's change", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const d = await dialog("Edit Uneven hem");
    await elsewhere({ name: "Wavy hem", class: "critical" });
    const stored = localStorage.getItem(KEY);
    const write = vi.spyOn(Storage.prototype, "setItem");
    rename(d, " Uneven hem ");
    await closed();
    expect(write.mock.calls.filter(([k]) => k === KEY)).toEqual([]);
    expect(localStorage.getItem(KEY)).toBe(stored);
    expect(toast).not.toHaveBeenCalled();
  });

  it("a type removed there is refused with a sentence, on the switch and in the dialog, and does not come back", async () => {
    const gone = "That defect type no longer exists.";
    renderAs(<DefectTypeList />, "usr-meera");
    const off = await button("Switch off Uneven hem");
    await defectTypeRepo.remove(HEM);
    fireEvent.click(off);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(gone));
    const d = await dialog("Edit Uneven hem");
    rename(d, "Crooked hem");
    expect(await d.findByRole("alert")).toHaveTextContent(gone);
    expect(await rows()).toHaveLength(13);
  });

  it("a double click on the switch switches once and does not flip back", async () => {
    renderAs(<DefectTypeList />, "usr-meera");
    const off = await button("Switch off Uneven hem");
    fireEvent.click(off);
    fireEvent.click(off);
    await button("Switch on Uneven hem");
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await one(HEM)).active).toBe(false);
    expect(toast).not.toHaveBeenCalledWith("Uneven hem is switched on.");
  });

  it("a one-field change by a role without the right is refused and changes nothing", async () => {
    const before = await rows();
    const error = "Only quality control or the founder can change defect types.";
    for (const change of [{ active: false }, { name: "Crooked hem" }]) {
      expect(await saveDefectType(change, { role: "sourcing" }, HEM)).toEqual({ ok: false, error });
    }
    expect(await rows()).toEqual(before);
  });
});
