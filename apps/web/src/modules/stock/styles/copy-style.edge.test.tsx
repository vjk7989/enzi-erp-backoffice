import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import NewStylePage from "@/app/(console)/stock/styles/new/page";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { techPackRepo } from "@/src/modules/making/tech-packs/data";
import { imageRepo } from "../images/data";
import { departmentRepo } from "../product-setup/data";
import { canManageStyles } from "./access";
import { ALL, styleRepo } from "./data";
import { StyleDetail } from "./style-detail";
import { StyleForm } from "./style-form";

const push = vi.fn();
const searchParams = vi.fn(() => new URLSearchParams(""));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => searchParams() }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const SOURCE = "sty-pace-tee";
const STAGES = [
  { name: "cut", mode: "in-house" as const },
  { name: "print", mode: "job-work" as const },
];

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save style" }));
const styles = async () => (await styleRepo.list(ALL)).items;
const openCopy = async () => {
  ui(<StyleForm copyId={SOURCE} />);
  await screen.findByDisplayValue("Copy of Pace Tee");
};
const saveCopyAs = async (code: string) => {
  fill("Code", code);
  save();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
  return (await styles()).find((s) => s.code === code)!;
};

beforeEach(() => {
  resetAll();
  push.mockClear();
  searchParams.mockClear();
  searchParams.mockImplementation(() => new URLSearchParams(""));
  vi.mocked(canManageStyles).mockReturnValue(true);
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Copy style — access (AC1)", () => {
  it("a user without style.manage sees no Copy action on the detail page", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StyleDetail id={SOURCE} />);
    await screen.findByRole("heading", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "Copy style" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit style" })).not.toBeInTheDocument();
  });

  it("a user without style.manage opening ?copy= directly gets no form", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StyleForm copyId={SOURCE} />);
    await screen.findByText(/Sourcing and the founder keep the styles list/);
    expect(screen.queryByRole("button", { name: "Save style" })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue("Copy of Pace Tee")).not.toBeInTheDocument();
  });
});

describe("Copy style — the code (AC3)", () => {
  it("saving with the code left blank is refused and nothing is created", async () => {
    const before = (await styles()).length;
    await openCopy();
    expect(screen.getByLabelText("Code")).toHaveValue("");
    save();
    expect(await screen.findByText("Use lower-case letters, digits and single hyphens")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(await styles()).toHaveLength(before);
  });

  it("saving with the source's own code is refused as a duplicate", async () => {
    const before = (await styles()).length;
    await openCopy();
    fill("Code", "pace-tee");
    save();
    expect(await screen.findByText("Another style already uses this code.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(await styles()).toHaveLength(before);
  });

  it("the source's code in upper case is still a duplicate (codes are lower-cased first)", async () => {
    await openCopy();
    fill("Code", "  PACE-TEE ");
    save();
    expect(await screen.findByText("Another style already uses this code.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Copy style — what is carried over (AC2, AC3, AC5)", () => {
  it("copied stage lists, field values and prices persist after save", async () => {
    const source = await styleRepo.update(SOURCE, { stages: STAGES, altStages: { name: "Outside", stages: [STAGES[1]] } });
    await openCopy();
    const copy = await saveCopyAs("pace-tee-copy");
    expect(copy.id).not.toBe(SOURCE);
    expect(copy.stages).toEqual(STAGES);
    expect(copy.altStages).toEqual({ name: "Outside", stages: [STAGES[1]] });
    expect(copy.attributes).toEqual(source.attributes);
    expect(copy).toMatchObject({ mrp: 2499, memberPrice: 2299, cost: 820, hsn: source.hsn, season: source.season, departmentId: source.departmentId });
    expect(copy.colours).toEqual(source.colours);
    expect(copy.sizes).toEqual(source.sizes);
  });

  it("leaves the source record byte-for-byte unchanged after save", async () => {
    await styleRepo.update(SOURCE, { stages: STAGES });
    const before = JSON.stringify(await styleRepo.get(SOURCE));
    const sourceHistory = (await activityRepo.list({ filters: { recordId: SOURCE }, pageSize: 100 })).items.length;
    await openCopy();
    await saveCopyAs("pace-tee-copy");
    expect(JSON.stringify(await styleRepo.get(SOURCE))).toBe(before);
    expect((await activityRepo.list({ filters: { recordId: SOURCE }, pageSize: 100 })).items).toHaveLength(sourceHistory);
  });

  it("barcodes, per-SKU values, pictures and tech packs are absent on the new style", async () => {
    await styleRepo.update(SOURCE, {
      gtins: { "pace-tee-ember-S": "4006381333931" },
      skuAttributes: { "pace-tee-ember-S": { fit: "Slim" } },
    });
    await openCopy();
    const copy = await saveCopyAs("pace-tee-copy");
    expect(copy.gtins).toBeUndefined();
    expect(copy.skuAttributes).toBeUndefined();
    expect((await imageRepo.list(ALL)).items.filter((i) => i.styleId === copy.id)).toHaveLength(0);
    expect((await techPackRepo.list(ALL)).items.filter((t) => t.styleId === copy.id)).toHaveLength(0);
    expect((await imageRepo.list(ALL)).items.filter((i) => i.styleId === SOURCE).length).toBeGreaterThan(0);
  });

  it("status is active and launch date blank even when the source is discontinued with a launch date", async () => {
    await styleRepo.update(SOURCE, { status: "discontinued", launchOn: "2027-03-01" });
    await openCopy();
    expect(screen.getByLabelText("Launch date")).toHaveValue("");
    const copy = await saveCopyAs("pace-tee-copy");
    expect(copy.status).toBe("active");
    expect(copy.launchOn).toBeUndefined();
  });

  it("writes exactly one history line, 'Added X, copied from Y', using the edited name", async () => {
    await openCopy();
    fill("Style name", "Pace Tee Two");
    const copy = await saveCopyAs("pace-tee-two");
    const history = (await activityRepo.list({ filters: { recordId: copy.id }, pageSize: 10 })).items;
    expect(history.map((h) => h.text)).toEqual(["Added Pace Tee Two, copied from Pace Tee"]);
  });
});

describe("Copy style — retired department and unknown ids (AC4)", () => {
  it("a retired department is left blank and must be picked before saving", async () => {
    const source = (await styleRepo.get(SOURCE))!;
    await departmentRepo.update(source.departmentId!, { status: "retired" });
    await openCopy();
    expect(screen.getByRole("combobox", { name: "Department" })).toHaveTextContent("Pick a department");
    fill("Code", "pace-tee-copy");
    save();
    expect(await screen.findByText("Pick a department.")).toBeInTheDocument();
    expect((await styles()).some((s) => s.code === "pace-tee-copy")).toBe(false);

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Department" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Accessories · Women · Women accessories" }));
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    const copy = (await styles()).find((s) => s.code === "pace-tee-copy")!;
    expect(copy.departmentId).toBeDefined();
    expect(copy.departmentId).not.toBe(source.departmentId);
    // Sizes come from the source, not from the newly picked department's defaults.
    expect(copy.sizes).toEqual(source.sizes);
  });

  it("an unknown id shows 'We could not find this style.' and no form", async () => {
    ui(<StyleForm copyId="sty-does-not-exist" />);
    expect(await screen.findByText("We could not find this style.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save style" })).not.toBeInTheDocument();
  });
});

describe("Copy style — the page and the prop (AC6)", () => {
  it("an empty ?copy= gives a blank new-style form", async () => {
    searchParams.mockImplementation(() => new URLSearchParams("copy="));
    ui(<NewStylePage />);
    expect(await screen.findByLabelText("Style name")).toHaveValue("");
    expect(screen.getByLabelText("Code")).toHaveValue("");
    expect(screen.queryByText("We could not find this style.")).not.toBeInTheDocument();
  });

  it("the page hands ?copy=<id> to the form, which fills from that style", async () => {
    searchParams.mockImplementation(() => new URLSearchParams(`copy=${SOURCE}`));
    ui(<NewStylePage />);
    expect(await screen.findByDisplayValue("Copy of Pace Tee")).toBeInTheDocument();
  });

  it("StyleForm reads the copy id from its prop, never from the URL", async () => {
    await openCopy();
    expect(searchParams).not.toHaveBeenCalled();
  });
});
