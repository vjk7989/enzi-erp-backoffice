import { MaterialSchema } from "@enzi/domain";
import type { HsnCode } from "@enzi/domain/product/hsn";
import type { Department } from "@enzi/domain/product/hierarchy";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import tree from "@/src/data/seed/stock/hierarchy.json";
import { materialRepo } from "../../buying/materials/data";
import { MaterialForm } from "../../buying/materials/material-form";
import { departmentRepo } from "../product-setup/data";
import { LevelDialog } from "../product-setup/level-dialog";
import { styleRepo } from "../styles/data";
import { StyleForm } from "../styles/style-form";
import { hsnHint, hsnRepo } from "./data";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../styles/access", () => ({ canManageStyles: vi.fn(() => true) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = async (label: string, option: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const HINT = "T-shirts and vests, knitted · 5% up to ₹2,500 a piece, else 18%";
const sentence = (code: string) => `HSN ${code} is not in the tax master. Add it in Tax master first.`;

const STAMP = "2026-01-01T00:00:00.000Z";
const MEN_TOPS = { ...tree.departments.find((d) => d.id === "dep-men-tops")!, createdAt: STAMP, updatedAt: STAMP } as Department;
const EMPTY_TREE = { divisions: [], sections: [], departments: [] };
const onSave = vi.fn(async () => {});

type FormCase = {
  name: string;
  open: () => Promise<void>;
  save: () => void;
  /** HSN as stored after save; the seed value if nothing was saved. */
  saved: () => Promise<string | undefined>;
  before: string;
  done: () => boolean;
};

const FORMS: FormCase[] = [
  {
    name: "style form",
    open: async () => {
      ui(<StyleForm id="sty-pace-tee" />);
      await screen.findByDisplayValue("pace-tee");
    },
    save: () => fireEvent.click(screen.getByRole("button", { name: "Save style" })),
    saved: async () => (await styleRepo.get("sty-pace-tee"))?.hsn,
    before: "6109",
    done: () => push.mock.calls.length > 0,
  },
  {
    name: "material form",
    open: async () => {
      ui(<MaterialForm id="mat-jer-ember" />);
      await screen.findByDisplayValue("FAB-JER-EMB");
    },
    save: () => fireEvent.click(screen.getByRole("button", { name: "Save material" })),
    saved: async () => (await materialRepo.get("mat-jer-ember"))?.hsn,
    before: "6006",
    done: () => push.mock.calls.length > 0,
  },
  {
    name: "department dialog",
    open: async () => {
      ui(<LevelDialog kind="department" existing={MEN_TOPS} parentId={MEN_TOPS.sectionId} tree={EMPTY_TREE} locked={false} onSave={onSave} onClose={() => {}} />);
      await screen.findByDisplayValue("Men tops");
    },
    save: () => fireEvent.click(screen.getByRole("button", { name: "Save changes" })),
    saved: async () => (onSave.mock.calls.at(-1) as unknown as [Department] | undefined)?.[0].hsn ?? "6109",
    before: "6109",
    done: () => onSave.mock.calls.length > 0,
  },
];

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  resetAll();
  push.mockClear();
  onSave.mockClear();
});

describe.each(FORMS)("HSN check on the $name", (form) => {
  it("hints today's rule for a known code, not a rate planned for later", async () => {
    const rec = (await hsnRepo.get("hsn-6109"))!;
    await hsnRepo.update(rec.id, { rates: [...rec.rates, { from: "2999-01-01", rule: { kind: "flat", rate: 40 } }] });
    await form.open();
    fill("HSN code", "6109");
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    expect(screen.queryByText(/40%/)).not.toBeInTheDocument();
  });

  it("refuses 6111 with the R5 form sentence and saves nothing", async () => {
    await form.open();
    fill("HSN code", "6111");
    form.save();
    expect(await screen.findByText(sentence("6111"))).toBeInTheDocument();
    expect(form.done()).toBe(false);
    expect(await form.saved()).toBe(form.before);
  });

  it("accepts a known code typed with spaces and saves it trimmed", async () => {
    await form.open();
    fill("HSN code", " 6109 ");
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    form.save();
    await waitFor(() => expect(form.done()).toBe(true));
    expect(screen.queryByText(/is not in the tax master/)).not.toBeInTheDocument();
    expect(await form.saved()).toBe("6109");
  });

  it("does not treat 610910 as 6109: no hint, refused on save", async () => {
    await form.open();
    fill("HSN code", "610910");
    await waitFor(() => expect(screen.queryByText(HINT)).not.toBeInTheDocument());
    form.save();
    expect(await screen.findByText(sentence("610910"))).toBeInTheDocument();
    expect(form.done()).toBe(false);
    expect(await form.saved()).toBe(form.before);
  });
});

describe("ITC and blank HSN on the material form", () => {
  it("does not check a blank or spaces-only HSN, and an old material reads Input tax credit allowed", async () => {
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.getByRole("combobox", { name: "ITC eligibility" })).toHaveTextContent("Input tax credit allowed");
    fill("HSN code", "   ");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect(screen.queryByText(/is not in the tax master/)).not.toBeInTheDocument();
    expect((await materialRepo.get("mat-jer-ember"))?.hsn).toBeUndefined();
  });

  it("starts a new material on Input tax credit allowed, and Not allowed saves ineligible", async () => {
    ui(<MaterialForm />);
    await screen.findByLabelText("Material name");
    expect(screen.getByRole("combobox", { name: "ITC eligibility" })).toHaveTextContent("Input tax credit allowed");
    fill("Material name", "Edge cloth");
    fill("Code", "FAB-EDGE");
    await choose("ITC eligibility", "Not allowed");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await materialRepo.list({ pageSize: 10_000 })).items.find((m) => m.code === "FAB-EDGE");
    expect(saved?.itc).toBe("ineligible");
  });

  it("keeps a stored itc when the material is edited", async () => {
    await materialRepo.update("mat-jer-ember", { itc: "capital-goods" });
    ui(<MaterialForm id="mat-jer-ember" />);
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.getByRole("combobox", { name: "ITC eligibility" })).toHaveTextContent("Capital goods");
    fill("Composition", "100% cotton, edited");
    fireEvent.click(screen.getByRole("button", { name: "Save material" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get("mat-jer-ember"))?.itc).toBe("capital-goods");
  });
});

describe("department dialog", () => {
  it("lists exactly the three domain ITC labels", async () => {
    await FORMS[2].open();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "ITC eligibility" }), { key: "Enter" });
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["Input tax credit allowed", "Capital goods", "Not allowed"]);
  });

  it("keeps Enter an HSN code for an empty HSN and does not show the master sentence", async () => {
    await FORMS[2].open();
    fill("HSN code", "  ");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter an HSN code")).toBeInTheDocument();
    expect(screen.queryByText(/is not in the tax master/)).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("style form with a department default outside the master", () => {
  it("refuses the department's HSN on save", async () => {
    await departmentRepo.update("dep-men-tops", { hsn: "9999" });
    ui(<StyleForm />);
    await choose("Department", "Apparel · Men · Men tops");
    expect(await screen.findByDisplayValue("9999")).toBeInTheDocument();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    fill("Style name", "Edge Tee");
    fill("Code", "edge-tee");
    fill("MRP in rupees", "1999");
    fill("Cost in rupees", "600");
    fill("Colour name", "Ember");
    fill("Colour code", "ember");
    fill("Fabric", "Cotton");
    await choose("Fit", "Slim");
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    expect(await screen.findByText(sentence("9999"))).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.list({ pageSize: 10_000 })).items.some((s) => s.code === "edge-tee")).toBe(false);
  });
});

describe("hsnHint", () => {
  const band = { kind: "band", low: 5, high: 18, upTo: 2500 } as const;
  const rec = (rates: HsnCode["rates"]): HsnCode => ({ id: "h", createdAt: STAMP, updatedAt: STAMP, code: "6109", description: "T-shirts and vests, knitted", rates });

  it("uses today's rule, not a past one or a future change", () => {
    const codes = [rec([{ from: "2017-07-01", rule: { kind: "flat", rate: 18 } }, { from: "2020-01-01", rule: band }, { from: "2999-01-01", rule: { kind: "flat", rate: 40 } }])];
    expect(hsnHint("6109", codes)).toBe(HINT);
    expect(hsnHint(" 6109 ", codes)).toBe(HINT);
  });

  it("gives undefined for an unknown, longer or blank code", () => {
    const codes = [rec([{ from: "2017-07-01", rule: band }])];
    expect(hsnHint("6111", codes)).toBeUndefined();
    expect(hsnHint("610910", codes)).toBeUndefined();
    expect(hsnHint("", codes)).toBeUndefined();
    expect(hsnHint("6109", [])).toBeUndefined();
  });
});

describe("MaterialSchema itc", () => {
  const base = { id: "m", createdAt: STAMP, updatedAt: STAMP };
  it("accepts the 3 values and none, and refuses anything else", async () => {
    const seeded = (await materialRepo.get("mat-jer-ember"))!;
    for (const itc of ["inputs", "capital-goods", "ineligible", undefined]) {
      expect(MaterialSchema.safeParse({ ...seeded, ...base, itc }).success).toBe(true);
    }
    for (const itc of ["Inputs", "not-eligible", ""]) {
      expect(MaterialSchema.safeParse({ ...seeded, ...base, itc }).success).toBe(false);
    }
  });
});
