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

const toast = vi.hoisted(() => vi.fn());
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
