// S5.13 edges: inspection list, plan form, record form, detail; every role, live AQL plan, tolerance limits, refusals, double clicks, routes.
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import defectTypes from "@/src/data/seed/making/defect-types.json";
import inspections from "@/src/data/seed/making/inspections.json";
import users from "@/src/data/seed/users.json";
import { USERS_KEY, readUsers } from "@/src/data/users";

import ListPage from "@/app/(console)/making/inspections/page";
import NewPage from "@/app/(console)/making/inspections/new/page";
import RecordPage from "@/app/(console)/making/inspections/record/page";
import ViewPage from "@/app/(console)/making/inspections/view/page";
import type { CorrectiveAction } from "@enzi/domain/production/corrective-action";
import type { Inspection } from "@enzi/domain/production/inspection";

import { actionRepo } from "../actions/data";
import { defectTypeRepo } from "../defects/data";
import { inspectionRepo } from "./data";
import { InspectionDetail } from "./detail";
import { InspectionForm } from "./form";
import { InspectionList } from "./list";
import { InspectionRecordForm } from "./record";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/making/inspections",
  useSearchParams: () => new URLSearchParams(params.q),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  params.q = "";
  push.mockClear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 13, 12, 0, 0));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const Strict = ({ children }: { children: ReactNode }) => <AppProviders strictSession>{children}</AppProviders>;
const as = (userId: string, ui: ReactElement, strict = false) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: strict ? Strict : AppProviders });
};
const switchOff = (id: string) =>
  localStorage.setItem(USERS_KEY, JSON.stringify(readUsers().map((u) => (u.id === id ? { ...u, status: "inactive" } : u))));
const ROLE_OF = Object.fromEntries(users.map((u) => [u.id, u.role]));
const ALL_USERS = users.map((u) => u.id);
const MANAGERS = ["usr-meera", "usr-aditi", "usr-sujith"];
const RECORDERS = ["usr-meera", "usr-sujith"];

const rows = async () => (await inspectionRepo.list({ pageSize: 1000 })).items;
const one = async (id: string) => (await inspectionRepo.get(id))!;
const recordedLines = (i: Inspection) => i.history.filter((h) => h.text.includes("recorded the result")).length;

/** A planned round-1 inspection of prd-000001 (Pace Tee v1 POMs) so the record form has POMs and is open to the founder. */
const plantRound1 = (id: string, lotSize: number, plannedOn = "2026-12-20") =>
  inspectionRepo.createWithId(id, {
    number: `INS-${id.toUpperCase()}`,
    kind: "final",
    locationId: "loc-kavya",
    productionOrderId: "prd-000001",
    plannedOn,
    lotSize,
    round: 1,
    status: "planned",
    defects: [],
    measurements: [],
    evidence: [],
    history: [],
  });

const pick = async (combo: string, option: string, root: HTMLElement = document.body) => {
  fireEvent.pointerDown(await within(root).findByRole("combobox", { name: combo }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  const hit = (await screen.findAllByRole("option")).find((o) => o.textContent === option);
  expect(hit, option).toBeDefined();
  fireEvent.click(hit!);
};
const upload = async (name: string, root: HTMLElement = document.body) => {
  fireEvent.change(await within(root).findByLabelText("Add a file"), { target: { files: [new File(["x"], name, { type: "image/jpeg" })] } });
  await within(root).findByText(name);
};
const planText = () => screen.getByText(/Sampling plan: code letter|Enter the lot size/).textContent;
const ddOf = (dt: string) => screen.getByText(dt).nextElementSibling?.textContent;
const measure = (values: Record<string, string>) => {
  for (const [label, v] of Object.entries(values)) fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
};
const SPEC_TEE_M = { "CH M": "52", "LEN M": "70", "SLV M": "21", "SH M": "44", "NK M": "18" };
const missingList = () => screen.getByRole("heading", { name: "What is missing" }).parentElement!.textContent ?? "";

// ---------------------------------------------------------------- AC 1: Plan
describe("InspectionForm: who can plan (AC 1)", () => {
  it.each(ALL_USERS)("%s sees the form only when the role holds inspection.manage", async (id) => {
    as(id, <InspectionForm />);
    if (MANAGERS.includes(id)) expect(await screen.findByRole("button", { name: "Plan inspection" })).toBeInTheDocument();
    else {
      expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Plan inspection" })).toBeNull();
    }
  });

  it("an inactive qc user cannot plan", async () => {
    switchOff("usr-meera");
    as("usr-meera", <InspectionForm />, true);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });
});

describe("InspectionForm: ?prd= defaults and the live plan (AC 1, AC 2)", () => {
  it.each([
    ["prd-000001", "Kavya Apparels Tiruppur", "500", "code letter H, check 50 pieces, accept up to 5, reject at 6."],
    ["prd-000002", "Kavya Apparels Tiruppur", "800", "code letter J, check 80 pieces, accept up to 7, reject at 8."],
    ["prd-000004", "Lanka Knit Works Colombo", "400", "code letter H, check 50 pieces, accept up to 5, reject at 6."],
  ])("%s defaults to final at %s with lot %s", async (prd, place, lot, plan) => {
    as("usr-aditi", <InspectionForm prd={prd} />);
    expect(await screen.findByRole("combobox", { name: "Place" })).toHaveTextContent(place);
    expect(screen.getByRole("combobox", { name: "Kind" })).toHaveTextContent("Final");
    expect(screen.getByLabelText("Lot size (pieces)")).toHaveValue(lot);
    expect(planText()).toContain(plan);
  });

  it.each([
    ["20", "code letter C, check 3 pieces, accept up to 0, reject at 1."],
    ["25", "code letter C, check 3 pieces, accept up to 0, reject at 1."],
    ["26", "code letter D, check 13 pieces, accept up to 1, reject at 2."],
    ["40", "code letter D, check 13 pieces, accept up to 1, reject at 2."],
    ["90", "code letter E, check 13 pieces, accept up to 1, reject at 2."],
    ["91", "code letter F, check 20 pieces, accept up to 2, reject at 3."],
    ["150", "code letter F, check 20 pieces, accept up to 2, reject at 3."],
    ["280", "code letter G, check 32 pieces, accept up to 3, reject at 4."],
    ["281", "code letter H, check 50 pieces, accept up to 5, reject at 6."],
    ["500", "code letter H, check 50 pieces, accept up to 5, reject at 6."],
    ["501", "code letter J, check 80 pieces, accept up to 7, reject at 8."],
    ["1200", "code letter J, check 80 pieces, accept up to 7, reject at 8."],
    ["1201", "code letter K, check 125 pieces, accept up to 10, reject at 11."],
  ])("typing lot %s updates the plan live to %s", async (lot, plan) => {
    as("usr-meera", <InspectionForm prd="prd-000001" />);
    fireEvent.change(await screen.findByLabelText("Lot size (pieces)"), { target: { value: lot } });
    expect(planText()).toContain(plan);
  });

  it.each(["", "0", "-5", "12.5", "abc"])("lot %j shows no plan and planning is refused with nothing written", async (lot) => {
    as("usr-meera", <InspectionForm prd="prd-000001" />);
    fireEvent.change(await screen.findByLabelText("Lot size (pieces)"), { target: { value: lot } });
    expect(planText()).toBe("Enter the lot size to see the sampling plan.");
    fireEvent.click(screen.getByRole("button", { name: "Plan inspection" }));
    expect(await screen.findByText("The lot size must be a whole number above 0.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(7);
    expect(push).not.toHaveBeenCalled();
  });

  it("an unknown ?prd= id picks nothing, shows no plan, and planning is refused", async () => {
    as("usr-meera", <InspectionForm prd="prd-999999" />);
    expect(await screen.findByRole("combobox", { name: "Place" })).toHaveTextContent("Choose a place");
    expect(screen.getByLabelText("Lot size (pieces)")).toHaveValue("");
    expect(planText()).toBe("Enter the lot size to see the sampling plan.");
    fireEvent.change(screen.getByLabelText("Lot size (pieces)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Plan inspection" }));
    expect(await screen.findByText("Pick the production order or purchase order to inspect.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(7);
  });

  it("planning from ?prd= saves final at the factory, lot = pieces, today, round 1, and opens it", async () => {
    as("usr-aditi", <InspectionForm prd="prd-000001" />);
    fireEvent.click(await screen.findByRole("button", { name: "Plan inspection" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await rows()).find((i) => i.number === "INS-000008")!;
    expect(made).toMatchObject({ kind: "final", locationId: "loc-kavya", productionOrderId: "prd-000001", plannedOn: "2026-12-13", lotSize: 500, round: 1, status: "planned" });
    expect(made.poId).toBeUndefined();
    expect(push).toHaveBeenCalledWith(`/making/inspections/view?id=${made.id}`);
  });

  it("an edited lot and kind are what get saved", async () => {
    as("usr-meera", <InspectionForm prd="prd-000002" />);
    fireEvent.change(await screen.findByLabelText("Lot size (pieces)"), { target: { value: "40" } });
    await pick("Kind", "In-line");
    fireEvent.click(screen.getByRole("button", { name: "Plan inspection" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await rows()).find((i) => i.number === "INS-000008")).toMatchObject({ kind: "inline", lotSize: 40 });
  });

  it("a double click on Plan inspection saves one inspection", async () => {
    as("usr-sujith", <InspectionForm prd="prd-000003" />);
    const btn = await screen.findByRole("button", { name: "Plan inspection" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(await rows()).toHaveLength(8);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("an empty date is refused", async () => {
    as("usr-meera", <InspectionForm prd="prd-000001" />);
    fireEvent.change(await screen.findByLabelText("Planned for"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Plan inspection" }));
    expect(await screen.findByText("Pick a date.")).toBeInTheDocument();
    expect(await rows()).toHaveLength(7);
  });
});

// ---------------------------------------------------------------- AC 2: Record
describe("InspectionRecordForm: who can record (AC 2)", () => {
  it.each(ALL_USERS)("%s on round 1: only qc and founder get the form", async (id) => {
    as(id, <InspectionRecordForm id="ins-000007" />);
    if (RECORDERS.includes(id)) expect(await screen.findByRole("button", { name: "Record result" })).toBeInTheDocument();
    else {
      expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Record result" })).toBeNull();
    }
  });

  it.each(ALL_USERS)("%s on round 2: only qc gets the form", async (id) => {
    as(id, <InspectionRecordForm id="ins-000005" />);
    if (ROLE_OF[id] === "qc") expect(await screen.findByRole("button", { name: "Record result" })).toBeInTheDocument();
    else {
      expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Record result" })).toBeNull();
    }
  });

  it("an inactive qc user cannot record", async () => {
    switchOff("usr-meera");
    as("usr-meera", <InspectionRecordForm id="ins-000007" />, true);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });

  it("an inspection already recorded cannot be recorded again", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000001" />);
    expect(await screen.findByText("This inspection already has its result.")).toBeInTheDocument();
  });

  it("an unknown id says the inspection is not found", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-missing" />);
    expect(await screen.findByText("We could not find that inspection.")).toBeInTheDocument();
  });
});

describe("InspectionRecordForm: live AQL plan (AC 2, ADR-049 addendum 1)", () => {
  it.each([
    [20, "C", "3", "0", "1"],
    [25, "C", "3", "0", "1"],
    [26, "D", "13", "1", "2"],
    [40, "D", "13", "1", "2"],
    [90, "E", "13", "1", "2"],
    [91, "F", "20", "2", "3"],
    [500, "H", "50", "5", "6"],
    [501, "J", "80", "7", "8"],
  ])("lot %i shows code %s, n %s, Ac %s, Re %s", async (lot, code, n, ac, re) => {
    await plantRound1("t-lot", lot);
    as("usr-meera", <InspectionRecordForm id="t-lot" />);
    expect(await screen.findByText("Code letter")).toBeInTheDocument();
    expect([ddOf("Code letter"), ddOf("Check this many pieces"), ddOf("Accept up to (Ac)"), ddOf("Reject at (Re)")]).toEqual([code, n, ac, re]);
  });

  it("lot 40 (Ac 1): one minor passes, two minor fail and ask for an outcome", async () => {
    await plantRound1("t-40", 40);
    as("usr-meera", <InspectionRecordForm id="t-40" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    expect(screen.getByText("Pass")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "What happens to the lot" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "2" } });
    expect(await screen.findByText("Fail")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "What happens to the lot" })).toBeInTheDocument();
    expect(missingList()).toContain("Pick an outcome for the failed inspection: rework or send back.");
  });

  it("lot 20 (Ac 0): a single minor defect already fails", async () => {
    await plantRound1("t-20", 20);
    as("usr-meera", <InspectionRecordForm id="t-20" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    expect(await screen.findByText("Fail")).toBeInTheDocument();
  });

  it("one critical defect fails even a large lot", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    await pick("Class of defect 1", "Critical");
    expect(await screen.findByText("Fail")).toBeInTheDocument();
  });
});

describe("InspectionRecordForm: measurements against the pinned tech pack (AC 2)", () => {
  it("shows a row per POM of the pack pinned on the order (Pace Tee v1, not the v2 draft)", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000005" />);
    expect(await screen.findByLabelText("CH M")).toHaveAttribute("placeholder", "52");
    for (const code of ["CH", "LEN", "SLV", "SH", "NK"]) expect(screen.getByLabelText(`${code} XS`)).toBeInTheDocument();
  });

  it.each([
    ["CH M", "53", false],
    ["CH M", "51", false],
    ["CH M", "53.1", true],
    ["CH M", "50.9", true],
    ["NK M", "18.5", false],
    ["NK M", "17.5", false],
    ["NK M", "18.51", true],
    ["SLV XL", "22.5", false],
    ["SLV XL", "22.6", true],
  ] as const)("%s = %s out of tolerance: %s (exactly ± tolerance is fine)", async (label, v, out) => {
    as("usr-meera", <InspectionRecordForm id="ins-000005" />);
    const input = await screen.findByLabelText(label);
    fireEvent.change(input, { target: { value: v } });
    const cell = input.closest("td")!;
    expect(within(cell).queryByText("Out of tolerance") !== null).toBe(out);
    expect(input.getAttribute("aria-invalid") === "true").toBe(out);
  });

  it("an out-of-tolerance value counts as a major defect in the live suggestion", async () => {
    await plantRound1("t-m20", 20);
    as("usr-meera", <InspectionRecordForm id="t-m20" />);
    await screen.findByLabelText("CH M");
    measure({ ...SPEC_TEE_M });
    expect(await screen.findByText("Pass")).toBeInTheDocument();
    measure({ "CH M": "54" });
    expect(await screen.findByText("Fail")).toBeInTheDocument();
    expect(screen.getByText(/critical 0 · major 1 · minor 0/)).toBeInTheDocument();
  });

  it("each unmeasured POM is listed as missing until measured", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000005" />);
    await screen.findByLabelText("CH M");
    expect(missingList()).toContain("Measure Chest (1 cm below armhole) (CH).");
    measure({ "CH M": "52" });
    await waitFor(() => expect(missingList()).not.toContain("(CH)."));
    expect(missingList()).toContain("(NK).");
  });

  it("a PO inspection with no tech pack says there is nothing to measure", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    expect(await screen.findByText("There is no tech pack to measure against for this inspection.")).toBeInTheDocument();
  });
});

describe("InspectionRecordForm: refusals write nothing (AC 2)", () => {
  it("no evidence: listed as missing, save refused, inspection still planned", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Record result" }));
    await waitFor(() => expect(screen.getAllByText("Attach at least one photo or document as evidence.")).toHaveLength(2));
    expect((await one("ins-000007")).status).toBe("planned");
    expect(push).not.toHaveBeenCalled();
  });

  it("a major defect without a photo: missing sentence, save refused; with a photo it saves", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    await pick("Type of defect 1", "Loose thread");
    await pick("Class of defect 1", "Major");
    expect(await screen.findByText("A major or critical defect needs a photo.")).toBeInTheDocument();
    expect(screen.getByText("Photo for defect 1 (needed)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    expect(await screen.findByText("Every major or critical defect needs a photo.")).toBeInTheDocument();
    expect((await one("ins-000007")).status).toBe("planned");

    fireEvent.change(screen.getByLabelText(/Photo for defect 1/), { target: { files: [new File(["p"], "seam.jpg", { type: "image/jpeg" })] } });
    expect(await screen.findByText("Attached: seam.jpg")).toBeInTheDocument();
    expect(screen.queryByText("A major or critical defect needs a photo.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/making/inspections/view?id=ins-000007"));
    const saved = await one("ins-000007");
    expect(saved.status).toBe("passed");
    expect(saved.defects[0]).toMatchObject({ class: "major", qty: 1, photo: { name: "seam.jpg" } });
  });

  it("two major defects without photos are counted in the sentence", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    await pick("Class of defect 1", "Major");
    await pick("Class of defect 2", "Critical");
    expect(await screen.findByText("2 major or critical defects need a photo.")).toBeInTheDocument();
  });

  it.each(["0", "abc", "1.5", ""])("defect pieces %j is refused", async (qty) => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: qty } });
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    expect(await screen.findByText("Defect quantities must be whole numbers of 1 or more.")).toBeInTheDocument();
    expect((await one("ins-000007")).status).toBe("planned");
  });

  it("a failed suggestion with no outcome is refused", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    await pick("Type of defect 1", "Loose thread");
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    expect(await screen.findByText("A failed inspection needs an outcome: rework or send back.")).toBeInTheDocument();
    expect((await one("ins-000007")).status).toBe("planned");
  });
});

describe("InspectionRecordForm: outcome only when failed (AC 2)", () => {
  it("lot 1500 (Ac 10): 11 minor fail and show the outcome; back to 10 hides it and saves passed with no outcome", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    expect(await screen.findByText("Code letter")).toBeInTheDocument();
    expect(ddOf("Accept up to (Ac)")).toBe("10");
    await upload("lot.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Add a defect" }));
    await pick("Type of defect 1", "Loose thread");
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "11" } });
    await pick("What happens to the lot", "Sent to rework");
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "10" } });
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "What happens to the lot" })).toBeNull());
    expect(screen.getByText("Pass")).toBeInTheDocument();
    expect(missingList()).toContain("Nothing. The result can be recorded.");
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = await one("ins-000007");
    expect(saved.status).toBe("passed");
    expect(saved.outcome).toBeUndefined();
  });

  it("a failed lot sent back is saved failed with that outcome and a history line", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
    await pick("Type of defect 1", "Loose thread");
    fireEvent.change(screen.getByLabelText("Pieces (defect 1)"), { target: { value: "11" } });
    await pick("What happens to the lot", "Sent back to the supplier");
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = await one("ins-000007");
    expect([saved.status, saved.outcome]).toEqual(["failed", "send-back"]);
    expect(saved.history.at(-1)?.text).toBe("Meera Iyer recorded the result: failed, send-back.");
    expect(toast).toHaveBeenCalledWith("INS-000007 is recorded as failed.");
  });
});

describe("InspectionRecordForm: full record, founder round 1, double click, concurrency (AC 2)", () => {
  it("qc records round 2 with every POM measured and evidence: saved passed with measurements", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000005" />);
    await screen.findByLabelText("CH M");
    measure(SPEC_TEE_M);
    await upload("reworked.jpg");
    expect(missingList()).toContain("Nothing. The result can be recorded.");
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/making/inspections/view?id=ins-000005"));
    const saved = await one("ins-000005");
    expect(saved.status).toBe("passed");
    expect(saved.measurements).toHaveLength(5);
    expect(saved.evidence.map((e) => e.name)).toEqual(["reworked.jpg"]);
  });

  it("the founder records a round 1", async () => {
    await plantRound1("t-f", 40);
    as("usr-sujith", <InspectionRecordForm id="t-f" />);
    await screen.findByLabelText("CH M");
    measure(SPEC_TEE_M);
    await upload("lot.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await one("t-f")).status).toBe("passed");
  });

  it("a double click on Record result saves once", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    const btn = screen.getByRole("button", { name: "Record result" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(push).toHaveBeenCalledTimes(1);
    expect(recordedLines(await one("ins-000007"))).toBe(1);
  });

  it("two open forms saving at once record one result; the other is refused", async () => {
    const a = as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    const b = as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("a.jpg", a.container);
    await upload("b.jpg", b.container);
    fireEvent.click(within(a.container).getByRole("button", { name: "Record result" }));
    fireEvent.click(within(b.container).getByRole("button", { name: "Record result" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 100));
    expect(push).toHaveBeenCalledTimes(1);
    expect(recordedLines(await one("ins-000007"))).toBe(1);
  });
});

// ---------------------------------------------------------------- AC 2/3: Detail
describe("InspectionDetail: record button by role (AC 2)", () => {
  it.each(ALL_USERS)("%s on planned round 1 ins-000007", async (id) => {
    as(id, <InspectionDetail id="ins-000007" />);
    await screen.findByRole("heading", { level: 1, name: "Mill inspection INS-000007" });
    const link = screen.queryByRole("link", { name: "Record result" });
    if (RECORDERS.includes(id)) expect(link).toHaveAttribute("href", "/making/inspections/record?id=ins-000007");
    else {
      expect(link).toBeNull();
      expect(screen.getByText("Only quality control or the founder can record a result.")).toBeInTheDocument();
    }
  });

  it.each(ALL_USERS)("%s on planned round 2 ins-000005", async (id) => {
    as(id, <InspectionDetail id="ins-000005" />);
    await screen.findByRole("heading", { level: 1, name: "In-line inspection INS-000005" });
    const link = screen.queryByRole("link", { name: "Record result" });
    if (ROLE_OF[id] === "qc") expect(link).toBeInTheDocument();
    else expect(link).toBeNull();
    if (ROLE_OF[id] === "founder") expect(screen.getByText("Only quality control can record a re-inspection.")).toBeInTheDocument();
  });

  it("an inactive qc user sees no record button", async () => {
    switchOff("usr-meera");
    as("usr-meera", <InspectionDetail id="ins-000007" />, true);
    await screen.findByRole("heading", { level: 1, name: "Mill inspection INS-000007" });
    expect(screen.queryByRole("link", { name: "Record result" })).toBeNull();
  });

  it("a recorded inspection offers no record button even to qc", async () => {
    as("usr-meera", <InspectionDetail id="ins-000001" />);
    await screen.findByRole("heading", { level: 1, name: "Final inspection INS-000001" });
    expect(screen.queryByRole("link", { name: "Record result" })).toBeNull();
  });

  it("an unknown id says not found", async () => {
    as("usr-meera", <InspectionDetail id="ins-missing" />);
    expect(await screen.findByText("We could not find that inspection.")).toBeInTheDocument();
  });
});

describe("InspectionDetail: plan re-inspection (AC 3)", () => {
  beforeEach(async () => {
    await inspectionRepo.remove("ins-000005");
  });

  it.each(ALL_USERS)("%s on failed-rework ins-000004 with no later round", async (id) => {
    as(id, <InspectionDetail id="ins-000004" />);
    await screen.findByRole("heading", { level: 1, name: "In-line inspection INS-000004" });
    const btn = screen.queryByRole("button", { name: "Plan re-inspection" });
    if (ROLE_OF[id] === "qc") expect(btn).toBeInTheDocument();
    else {
      expect(btn).toBeNull();
      expect(screen.getByText("Only quality control can plan a re-inspection.")).toBeInTheDocument();
    }
  });

  it("an inactive qc user cannot plan the re-inspection", async () => {
    switchOff("usr-meera");
    as("usr-meera", <InspectionDetail id="ins-000004" />, true);
    expect(await screen.findByText("Only quality control can plan a re-inspection.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan re-inspection" })).toBeNull();
  });

  it("qc plans round 2 on the chosen date with the same lot and place, then the button goes", async () => {
    as("usr-meera", <InspectionDetail id="ins-000004" />);
    fireEvent.change(await screen.findByLabelText("Re-inspect on"), { target: { value: "2026-12-18" } });
    fireEvent.click(screen.getByRole("button", { name: "Plan re-inspection" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const made = (await rows()).filter((i) => i.previousId === "ins-000004");
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ round: 2, kind: "inline", locationId: "loc-kavya", productionOrderId: "prd-000001", lotSize: 300, plannedOn: "2026-12-18", status: "planned" });
    expect(push).toHaveBeenCalledWith(`/making/inspections/view?id=${made[0]!.id}`);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Plan re-inspection" })).toBeNull());
  });

  it("a double click plans one re-inspection", async () => {
    as("usr-meera", <InspectionDetail id="ins-000004" />);
    const btn = await screen.findByRole("button", { name: "Plan re-inspection" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect((await rows()).filter((i) => i.previousId === "ins-000004")).toHaveLength(1);
  });

  it("two open pages planning at once: one round 2, the second refused", async () => {
    const a = as("usr-meera", <InspectionDetail id="ins-000004" />);
    const b = as("usr-meera", <InspectionDetail id="ins-000004" />);
    const ba = await within(a.container).findByRole("button", { name: "Plan re-inspection" });
    const bb = await within(b.container).findByRole("button", { name: "Plan re-inspection" });
    fireEvent.click(ba);
    fireEvent.click(bb);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("This inspection already has a later round."));
    expect((await rows()).filter((i) => i.previousId === "ins-000004")).toHaveLength(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("an empty re-inspection date is refused and nothing is planned", async () => {
    as("usr-meera", <InspectionDetail id="ins-000004" />);
    fireEvent.change(await screen.findByLabelText("Re-inspect on"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Plan re-inspection" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Pick a date."));
    expect((await rows()).filter((i) => i.previousId === "ins-000004")).toHaveLength(0);
  });

  it("a passed or send-back inspection offers no re-inspection", async () => {
    const v = as("usr-meera", <InspectionDetail id="ins-000006" />);
    await screen.findByRole("heading", { level: 1, name: "Final inspection INS-000006" });
    expect(screen.queryByRole("button", { name: "Plan re-inspection" })).toBeNull();
    v.unmount();
    await inspectionRepo.update("ins-000004", { outcome: "send-back" });
    as("usr-meera", <InspectionDetail id="ins-000004" />);
    expect(await screen.findByText("Sent back to the supplier.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan re-inspection" })).toBeNull();
  });
});

// ---------------------------------------------------------------- AC 4: List
const section = (title: string) => screen.getByRole("heading", { level: 2, name: new RegExp(`^${title}`) }).closest("section")!;
const numbersIn = (title: string) => within(section(title)).queryAllByRole("link").map((a) => a.textContent);

describe("InspectionList (AC 4)", () => {
  it.each(ALL_USERS)("%s sees the Plan inspection button only with inspection.manage", async (id) => {
    as(id, <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    expect(screen.queryByRole("link", { name: /Plan inspection/ }) !== null).toBe(MANAGERS.includes(id));
  });

  it("an inactive qc user sees no Plan inspection button", async () => {
    switchOff("usr-meera");
    as("usr-meera", <InspectionList />, true);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    expect(screen.queryByRole("link", { name: /Plan inspection/ })).toBeNull();
  });

  it("planned is ordered overdue, then today, then future; Today and Overdue are flagged", async () => {
    await plantRound1("t-today", 100, "2026-12-13");
    await plantRound1("t-later", 100, "2027-01-05");
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "9 inspections, 4 planned" });
    expect(numbersIn("Planned")).toEqual(["INS-000007", "INS-T-TODAY", "INS-000005", "INS-T-LATER"]);
    const planned = section("Planned");
    expect(within(planned).getAllByText("Overdue")).toHaveLength(1);
    expect(within(planned).getAllByText("Today")).toHaveLength(1);
  });

  it("seed groups: failed is empty while each fail has a later round, passed is newest first, superseded fails are hidden", async () => {
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    expect(numbersIn("Failed")).toEqual([]);
    expect(within(section("Failed")).getByText("No failed inspection.")).toBeInTheDocument();
    expect(numbersIn("Passed")).toEqual(["INS-000001", "INS-000003", "INS-000006"]);
    expect(screen.queryByRole("link", { name: "INS-000002" })).toBeNull();
  });

  it("a failed rework with no later round shows under Failed as awaiting re-inspection", async () => {
    await inspectionRepo.remove("ins-000005");
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "6 inspections, 1 planned" });
    expect(numbersIn("Failed")).toEqual(["INS-000004"]);
    expect(within(section("Failed")).getByText("Awaiting re-inspection")).toBeInTheDocument();
  });

  it("the headings appear in the order Planned, Failed, Passed", async () => {
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.replace(/\s*\(\d+\)$/, ""))).toEqual(["Planned", "Failed", "Passed"]);
  });

  it("filter by kind Mill leaves only ins-000007; by kind Final leaves no planned row", async () => {
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    await pick("Kind", "Mill");
    await waitFor(() => expect(numbersIn("Planned")).toEqual(["INS-000007"]));
    expect(numbersIn("Passed")).toEqual([]);
    await pick("Kind", "Final");
    await waitFor(() => expect(numbersIn("Passed")).toEqual(["INS-000001", "INS-000003", "INS-000006"]));
    expect(numbersIn("Planned")).toEqual([]);
    await pick("Kind", "All kinds");
    await waitFor(() => expect(numbersIn("Planned")).toHaveLength(2));
  });

  it("filter by place Lanka leaves only ins-000006; Shree only ins-000007", async () => {
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    await pick("Place", "Lanka Knit Works Colombo");
    await waitFor(() => expect(numbersIn("Passed")).toEqual(["INS-000006"]));
    expect(numbersIn("Planned")).toEqual([]);
    await pick("Place", "Shree Textiles Surat");
    await waitFor(() => expect(numbersIn("Planned")).toEqual(["INS-000007"]));
    expect(numbersIn("Passed")).toEqual([]);
  });

  it("the place filter offers only places that have an inspection", async () => {
    as("usr-meera", <InspectionList />);
    await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" });
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Place" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const opts = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(opts.sort()).toEqual(["All places", "Kavya Apparels Tiruppur", "Lanka Knit Works Colombo", "Shree Textiles Surat"].sort());
  });
});

// ---------------------------------------------------------------- routes
describe("inspection routes", () => {
  it("the list route renders", async () => {
    as("usr-anil", <ListPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "7 inspections, 2 planned" })).toBeInTheDocument();
  });

  it("/view?id=ins-000003 renders and links back to round 1", async () => {
    params.q = "id=ins-000003";
    as("usr-anil", <ViewPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Final inspection INS-000003" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "INS-000002" })).toHaveAttribute("href", "/making/inspections/view?id=ins-000002");
  });

  it.each(["", "id=", "id=%20"])("/view and /record with %j say no record was chosen", async (q) => {
    params.q = q;
    const v = as("usr-meera", <ViewPage />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
    v.unmount();
    as("usr-meera", <RecordPage />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
  });

  it("/record?id=ins-000007 renders the record form for qc", async () => {
    params.q = "id=ins-000007";
    as("usr-meera", <RecordPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Record INS-000007" })).toBeInTheDocument();
  });

  it("/new?prd=prd-000004 defaults the place to Lanka and the lot to 400", async () => {
    params.q = "prd=prd-000004";
    as("usr-meera", <NewPage />);
    expect(await screen.findByRole("combobox", { name: "Place" })).toHaveTextContent("Lanka Knit Works Colombo");
    expect(screen.getByLabelText("Lot size (pieces)")).toHaveValue("400");
  });

  it("/new with no prd starts empty", async () => {
    as("usr-meera", <NewPage />);
    expect(await screen.findByRole("combobox", { name: "What is inspected" })).toHaveTextContent("Choose a production order or purchase order");
    expect(planText()).toBe("Enter the lot size to see the sampling plan.");
  });
});

// ---------------------------------------------------------------- E32.3: defect types
describe("InspectionRecordForm: defect types (E32.3)", () => {
  const addLine = async () => fireEvent.click(await screen.findByRole("button", { name: "Add a defect" }));
  const box = (what: "Type" | "Class", n: number) => screen.getByRole("combobox", { name: `${what} of defect ${n}` });
  const record = () => fireEvent.click(screen.getByRole("button", { name: "Record result" }));

  it("a defect without a type is refused and nothing is saved", async () => {
    const before = await one("ins-000007");
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    await addLine();
    fireEvent.change(screen.getByLabelText("What is wrong (defect 1), optional"), { target: { value: "Thread hanging" } });
    record();
    // once under "What is missing", once as the refusal
    await waitFor(() => expect(screen.getAllByText("Pick the type of defect 1.")).toHaveLength(2));
    expect(await one("ins-000007")).toEqual(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("names line 2 when only it lacks a type; once picked, both types are saved with empty notes", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await upload("lot.jpg");
    await addLine();
    await addLine();
    await pick("Type of defect 1", "Loose thread");
    record();
    await waitFor(() => expect(screen.getAllByText("Pick the type of defect 2.")).toHaveLength(2));
    expect(screen.queryByText("Pick the type of defect 1.")).toBeNull();
    expect((await one("ins-000007")).status).toBe("planned");

    await pick("Type of defect 2", "Uneven hem");
    record();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/making/inspections/view?id=ins-000007"));
    const saved = await one("ins-000007");
    expect(saved.status).toBe("passed");
    expect(saved.defects).toMatchObject([
      { typeId: "def-loose-thread", class: "minor", description: "", qty: 1 },
      { typeId: "def-uneven-hem", class: "minor", description: "", qty: 1 },
    ]);
  });

  it("a critical type fills the class, which fails the lot and asks for a photo", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await addLine();
    expect(screen.getByText("Pass")).toBeInTheDocument();
    await pick("Type of defect 1", "Needle fragment");
    expect(box("Class", 1)).toHaveTextContent("Critical");
    expect(screen.getByText("Fail")).toBeInTheDocument();
    expect(screen.getByText("Photo for defect 1 (needed)")).toBeInTheDocument();
  });

  it("removing the middle line keeps the type and the chosen class of the others, and a new line starts empty", async () => {
    as("usr-meera", <InspectionRecordForm id="ins-000007" />);
    await addLine();
    await addLine();
    await addLine();
    await pick("Type of defect 1", "Open seam");
    await pick("Type of defect 2", "Hole or tear");
    await pick("Type of defect 3", "Uneven hem");
    await pick("Class of defect 3", "Major");
    fireEvent.click(screen.getByRole("button", { name: "Remove defect 2" }));
    expect(screen.queryByRole("combobox", { name: "Type of defect 3" })).toBeNull();
    expect(box("Type", 1)).toHaveTextContent("Open seam");
    expect(box("Class", 1)).toHaveTextContent("Major");
    expect(box("Type", 2)).toHaveTextContent("Uneven hem");
    expect(box("Class", 2)).toHaveTextContent("Major");

    // the choice moved with its line: line 2 keeps its class, line 1 and the new line still refill
    await pick("Type of defect 2", "Hole or tear");
    expect(box("Class", 2)).toHaveTextContent("Major");
    await pick("Type of defect 1", "Loose thread");
    expect(box("Class", 1)).toHaveTextContent("Minor");
    await addLine();
    expect(box("Type", 3)).toHaveTextContent("Pick a type");
    await pick("Type of defect 3", "Needle fragment");
    expect(box("Class", 3)).toHaveTextContent("Critical");
  });

  it("a type switched off after the result is no longer offered, but the inspection still shows its name", async () => {
    await inspectionRepo.update("ins-000007", { status: "passed", defects: [{ typeId: "def-stain", class: "minor", description: "", qty: 1 }] });
    await defectTypeRepo.update("def-stain", { active: false });
    await plantRound1("t-off", 40);
    const form = as("usr-meera", <InspectionRecordForm id="t-off" />);
    await addLine();
    fireEvent.pointerDown(box("Type", 1), { button: 0, ctrlKey: false, pointerType: "mouse" });
    const offered = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(offered).toHaveLength(defectTypes.length - 1);
    expect(offered).not.toContain("Stain or dirt mark");
    form.unmount();
    as("usr-meera", <InspectionDetail id="ins-000007" />);
    expect(within(await screen.findByRole("table", { name: "Defects found" })).getByText("Stain or dirt mark")).toBeInTheDocument();
  });

  it("an old inspection without types opens and shows its text", async () => {
    await inspectionRepo.update("ins-000007", { status: "passed", defects: [{ class: "major", description: "Collar sewn crooked", qty: 2 }] });
    as("usr-meera", <InspectionDetail id="ins-000007" />);
    const row = within(await screen.findByRole("table", { name: "Defects found" })).getByText("Collar sewn crooked").closest("tr")!;
    expect([...row.cells].slice(0, 4).map((c) => c.textContent)).toEqual(["—", "Major", "Collar sewn crooked", "2"]);
  });

  it("every seeded defect names a seeded defect type", () => {
    const known = defectTypes.map((t) => t.id);
    const used = inspections.flatMap((i) => i.defects.map((x) => x.typeId));
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((t) => !known.includes(t))).toEqual([]);
  });
});

// ---------------------------------------------------------------- E38.12: an inspection's corrective actions
describe("InspectionDetail: its corrective actions (E38.12)", () => {
  const plantAction = (n: number, over: Partial<CorrectiveAction>) =>
    actionRepo.createWithId(`ca-t${n}`, {
      number: `CA-00010${n}`,
      supplierId: "sup-kavya",
      problem: "Loose seam",
      ownerId: "usr-aditi",
      dueOn: "2027-01-05",
      status: "open",
      history: [],
      ...over,
    });
  const card = async () => (await screen.findByRole("heading", { name: "Corrective actions" })).parentElement!;
  const shown = (root: HTMLElement) => within(root).getAllByRole("listitem").map((li) => li.textContent);

  it("after it has passed, still lists its own in all three statuses, by number, each with its due date and link", async () => {
    await inspectionRepo.update("ins-000007", { status: "passed" });
    const source = { type: "inspection" as const, id: "ins-000007" };
    await plantAction(3, { source, status: "closed", dueOn: "2026-12-01" });
    await plantAction(1, { source, status: "open" });
    await plantAction(2, { source, status: "done", dueOn: "2027-02-28" });
    as("usr-meera", <InspectionDetail id="ins-000007" />);
    const root = await card();
    expect(shown(root)).toEqual(["CA-000101OpenDue 5 Jan", "CA-000102Done, to checkDue 28 Feb", "CA-000103ClosedDue 1 Dec"]);
    expect(within(root).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([1, 2, 3].map((n) => `/making/actions/view?id=ca-t${n}`));
  });

  it("leaves out another inspection's, a receipt's or roll's with the same id, and one without a source", async () => {
    await plantAction(1, { source: { type: "receipt", id: "ins-000004" } });
    await plantAction(2, { source: { type: "roll", id: "ins-000004" } });
    await plantAction(3, { source: { type: "inspection", id: "ins-0000040" } });
    await plantAction(4, {});
    as("usr-meera", <InspectionDetail id="ins-000004" />);
    expect(shown(await card())).toEqual(["CA-000001OpenDue 30 Jun"]);
    // the button to open another one stays
    expect(screen.getByRole("link", { name: "Open corrective action" })).toBeInTheDocument();
  });

  it("claims nothing while the actions are read, then lists them; with none of its own it stays hidden", async () => {
    const page = await actionRepo.list({ pageSize: 1000 });
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(actionRepo, "list").mockImplementation(async () => {
      await gate;
      return page;
    });
    try {
      const own = as("usr-meera", <InspectionDetail id="ins-000004" />);
      expect(await screen.findByRole("heading", { name: "What happens next" })).toBeInTheDocument();
      expect(spy).toHaveBeenCalled();
      expect(screen.queryByRole("heading", { name: "Corrective actions" })).toBeNull();
      release();
      expect(shown(await card())).toEqual(["CA-000001OpenDue 30 Jun"]);
      own.unmount();

      spy.mockClear();
      as("usr-meera", <InspectionDetail id="ins-000007" />);
      await screen.findByRole("heading", { name: "History" });
      await waitFor(() => expect(spy).toHaveBeenCalled());
      await spy.mock.results[0]!.value;
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole("heading", { name: "Corrective actions" })).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
