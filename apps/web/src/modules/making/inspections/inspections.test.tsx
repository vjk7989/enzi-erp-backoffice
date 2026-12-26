import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seed from "@/src/data/seed/making/inspections.json";
import orders from "@/src/data/seed/making/production-orders.json";
import locations from "@/src/data/seed/locations.json";

import { InspectionSchema, finalPassedQty, suggestResult } from "@enzi/domain/production/inspection";

import { defectTypeRepo } from "../defects/data";
import { inspectionRepo } from "./data";
import { InspectionDetail } from "./detail";
import { InspectionForm } from "./form";
import { InspectionList } from "./list";
import { InspectionRecordForm } from "./record";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 12, 0, 0));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe("inspection seed", () => {
  const all = seed.map((s) => InspectionSchema.parse({ ...s, createdAt: "x", updatedAt: "x" }));

  it("has fixed ids, real orders and places, and every recorded one carries evidence", () => {
    expect(all.map((i) => i.id)).toEqual(["ins-000001", "ins-000002", "ins-000003", "ins-000004", "ins-000005", "ins-000006", "ins-000007"]);
    for (const i of all) {
      expect(locations.some((l) => l.id === i.locationId), i.id).toBe(true);
      if (i.productionOrderId) expect(orders.some((o) => o.id === i.productionOrderId), i.id).toBe(true);
      if (i.status !== "planned") expect(i.evidence.length, i.id).toBeGreaterThan(0);
      for (const d of i.defects) if (d.class !== "minor") expect(d.photo, i.id).toBeDefined();
    }
  });

  it("recorded results agree with the sampling plan", () => {
    expect(finalPassedQty("prd-000002", all)).toBe(800);
    expect(finalPassedQty("prd-000003", all)).toBe(600);
    expect(finalPassedQty("prd-000004", all)).toBe(400);
    expect(finalPassedQty("prd-000001", all)).toBe(0);
    expect(suggestResult({ lotSize: 600 }, { defects: all[1]!.defects, measurements: [] }, [])).toBe("failed");
  });
});

describe("InspectionList", () => {
  it("groups planned (overdue first), failed and passed", async () => {
    as("usr-meera", <InspectionList />);
    expect(await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "INS-000007" })).toHaveAttribute("href", "/making/inspections/view?id=ins-000007");
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /^Failed/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Passed/ })).toBeInTheDocument();
  });
});

describe("InspectionForm", () => {
  it("defaults the place to the factory of the order's PO", async () => {
    as("usr-meera", <InspectionForm prd="prd-000001" />);
    expect(await screen.findByText(/Sampling plan: code letter/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Place" })).toHaveTextContent("Kavya");
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent("Final");
  });

  it("is view-only for the designer", async () => {
    as("usr-kabir", <InspectionForm />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });
});

describe("InspectionRecordForm", () => {
  it("shows the live plan and what is missing, and refuses a re-inspection for the founder", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    expect(await screen.findByText("Code letter")).toBeInTheDocument();
    expect(screen.getByText("Attach at least one photo or document as evidence.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "30" } });
    await waitFor(() => expect(screen.getByText(/Pick an outcome for the failed inspection/)).toBeInTheDocument());
  });

  it("blocks the founder from a round 2", async () => {
    as("usr-sujith", <InspectionRecordForm id="ins-000005" />);
    expect(await screen.findByText("Only quality control can record a re-inspection.")).toBeInTheDocument();
  });
});

const open = async (combo: string) =>
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
// by text: computing accessible names over every option is slow enough to time out
const option = async (name: string) => (await screen.findAllByRole("option")).find((o) => o.textContent === name);
const pick = async (combo: string, name: string) => {
  await open(combo);
  const hit = await option(name);
  expect(hit, name).toBeDefined();
  fireEvent.click(hit!);
};
const classBox = () => screen.getByRole("combobox", { name: "Class of defect 1" });

describe("defect types on a new result (E32.3)", () => {
  it("fills the class from the type until the user chooses one, and asks for a missing type", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    expect(screen.getByText("Pick the type of defect 1.")).toBeInTheDocument();
    await pick("Type of defect 1", "Hole or tear");
    expect(classBox()).toHaveTextContent("Critical");
    await pick("Type of defect 1", "Uneven hem");
    expect(classBox()).toHaveTextContent("Minor");
    expect(screen.queryByText("Pick the type of defect 1.")).toBeNull();
    await pick("Class of defect 1", "Major");
    await pick("Type of defect 1", "Hole or tear");
    expect(classBox()).toHaveTextContent("Major");
  });

  it("offers only active types, while an old inspection keeps the name and text of a switched off one", async () => {
    await defectTypeRepo.update("def-uneven-hem", { active: false });
    const view = as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    await open("Type of defect 1");
    await waitFor(async () => expect(await option("Open seam")).toBeDefined());
    expect(await option("Uneven hem")).toBeUndefined();
    view.unmount();
    as("usr-meera", <InspectionDetail id="ins-000006" />);
    const table = await screen.findByRole("table", { name: "Defects found" });
    expect(within(table).getAllByText("Uneven hem")).toHaveLength(2); // type name and the old text
  });
});

describe("InspectionDetail", () => {
  it("shows qc the follow-up round of a failed rework", async () => {
    as("usr-meera", <InspectionDetail id="ins-000002" />);
    expect(await screen.findByText(/Inspected again as/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan re-inspection" })).toBeNull();
  });

  it("lets qc plan the re-inspection when none exists, and tells the founder why not", async () => {
    await inspectionRepo.remove("ins-000005");
    const view = as("usr-meera", <InspectionDetail id="ins-000004" />);
    expect(await screen.findByRole("button", { name: "Plan re-inspection" })).toBeInTheDocument();
    view.unmount();
    as("usr-sujith", <InspectionDetail id="ins-000004" />);
    expect(await screen.findByText("Only quality control can plan a re-inspection.")).toBeInTheDocument();
  });
});

describe("an inspection's corrective actions", () => {
  it("lists only its own, with a link", async () => {
    as("usr-sujith", <InspectionDetail id="ins-000004" />);
    expect(await screen.findByRole("link", { name: "CA-000001" })).toHaveAttribute("href", "/making/actions/view?id=ca-000001");
    expect(screen.getByRole("heading", { name: "Corrective actions" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "CA-000002" })).not.toBeInTheDocument();
  });
});
