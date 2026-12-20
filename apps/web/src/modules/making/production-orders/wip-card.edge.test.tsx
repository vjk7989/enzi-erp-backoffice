// E19.5 edges: production order detail "Work in progress" card (spec e19 §2.1 R1-R4, §4.2, E19.5 AC 1).
import { render, screen, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { jobberBillRepo } from "../../buying/jobber-bills/data";
import { productionOrderRepo } from "./data";
import { ProductionOrderDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const open = (id: string) => {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return render(<ProductionOrderDetail id={id} />, { wrapper: AppProviders });
};
const card = async () => screen.findByRole("region", { name: "Work in progress" });
/** Waits for the facts, then returns the value cell of a fact. */
const factOf = async (label: string) => {
  const c = within(await card());
  await c.findByText("Pieces in work");
  // "Job work" is also a column header: take the label that sits in a fact cell.
  const hits = c.getAllByText(label, { exact: true }).map((e) => e.closest("[data-slot=fact-cell]")).filter(Boolean);
  expect(hits).toHaveLength(1);
  return hits[0] as HTMLElement;
};
const table = async () => within(await card()).findByRole("table", { name: "Work in progress by stage" });
/** The cell texts of the stage row whose first cell is `label`. */
const stageRow = async (label: string) => {
  const t = await table();
  const tr = within(t).getByText(label, { exact: true }).closest("tr")!;
  return Array.from(tr.querySelectorAll("td,th")).map((c) => c.textContent?.trim());
};
const bill = (status: "recorded" | "approved") =>
  jobberBillRepo.create({
    number: "JB-900001",
    supplierId: "sup-kavya",
    companyId: "co-in",
    supplierRef: "K/1",
    billDate: "2026-12-15",
    taxPct: 0,
    status,
    history: [],
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "j1", challan: "JWC-1", stage: "stitch", qty: 100, rate: 6 }],
  } as never);
const writtenOff = (at: string, reason: string) =>
  productionOrderRepo.update("prd-000001", {
    status: "closed",
    writeOff: { reason, toLocationId: "loc-bhiwandi", back: [], written: [], by: "Sujith", at },
  } as never);

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe("PRD-000001 seed figures (AC 1, R1-R3)", () => {
  it("facts: Material ₹18,720.00, Job work ₹0.00, Total ₹18,720.00, Pieces in work 482", async () => {
    open("prd-000001");
    expect(await factOf("Material")).toHaveTextContent("₹18,720.00");
    expect(await factOf("Job work")).toHaveTextContent("₹0.00");
    expect(await factOf("Total")).toHaveTextContent("₹18,720.00");
    expect(await factOf("Pieces in work")).toHaveTextContent("482");
  });

  it("table has the §4.2 columns in order", async () => {
    open("prd-000001");
    const heads = within(await table()).getAllByRole("columnheader").map((h) => h.textContent?.trim());
    expect(heads).toEqual(["Stage", "In", "Good", "Rejected", "In the stage", "Waiting", "Job work"]);
  });

  it("stage rows: Cut 500/492/8/0/192, Stitch 300/250/10/40/250, Finish and Pack zeros", async () => {
    open("prd-000001");
    expect(await stageRow("Cut")).toEqual(["Cut", "500", "492", "8", "0", "192", "₹0.00"]);
    expect(await stageRow("Stitch")).toEqual(["Stitch", "300", "250", "10", "40", "250", "₹0.00"]);
    expect(await stageRow("Finish")).toEqual(["Finish", "0", "0", "0", "0", "0", "₹0.00"]);
    expect(await stageRow("Pack")).toEqual(["Pack", "0", "0", "0", "0", "0", "₹0.00"]);
    expect(within(await table()).getAllByRole("row")).toHaveLength(5);
  });

  it("an unvalued material shows 'No cost yet: Woven main label.' (R1)", async () => {
    open("prd-000001");
    expect(await within(await card()).findByText("No cost yet: Woven main label.")).toBeInTheDocument();
  });

  it("an order with two unvalued materials lists both, material ₹0.00 (PRD-000002)", async () => {
    open("prd-000002");
    expect(await within(await card()).findByText("No cost yet: French terry 280 gsm, Cotton drawcord 140 cm.")).toBeInTheDocument();
    expect(await factOf("Material")).toHaveTextContent("₹0.00");
    expect(await factOf("Pieces in work")).toHaveTextContent("750");
  });
});

describe("job work (R2)", () => {
  it("an approved jobber bill shows per stage and in Job work and Total", async () => {
    await bill("approved");
    open("prd-000001");
    expect(await factOf("Job work")).toHaveTextContent("₹600.00");
    expect(await factOf("Total")).toHaveTextContent("₹19,320.00");
    expect(await factOf("Material")).toHaveTextContent("₹18,720.00");
    expect((await stageRow("Stitch")).at(-1)).toBe("₹600.00");
    expect((await stageRow("Cut")).at(-1)).toBe("₹0.00");
  });

  it("a recorded (not approved) bill adds no job work", async () => {
    await bill("recorded");
    open("prd-000001");
    expect(await factOf("Job work")).toHaveTextContent("₹0.00");
    expect(await factOf("Total")).toHaveTextContent("₹18,720.00");
    expect((await stageRow("Stitch")).at(-1)).toBe("₹0.00");
  });
});

describe("book (R4)", () => {
  it("an open non-co-in order shows 'Not valued (Singapore book)' and no figures", async () => {
    await productionOrderRepo.update("prd-000004", { status: "in-production", closeOut: undefined } as never);
    open("prd-000004");
    const c = within(await card());
    expect(await c.findByText("Not valued (Singapore book)")).toBeInTheDocument();
    expect(c.queryByRole("table")).toBeNull();
    expect(c.queryByText("Material")).toBeNull();
  });
});

describe("closed and written-off orders (AC 1, §4.2)", () => {
  it("closed by close-out says 'Closed: nothing is in progress.' and shows no table or facts", async () => {
    open("prd-000004");
    const c = within(await card());
    expect(await c.findByText("Closed: nothing is in progress.")).toBeInTheDocument();
    expect(c.queryByRole("table")).toBeNull();
    expect(c.queryByText("Pieces in work")).toBeNull();
    expect(c.queryByText("Not valued (Singapore book)")).toBeNull();
  });

  it("written off: a reason ending in a full stop is not doubled", async () => {
    await writtenOff("2026-12-19T10:00:00.000Z", "Style dropped.");
    open("prd-000001");
    const c = within(await card());
    expect(await c.findByText("Written off by Sujith on 19 Dec 2026: Style dropped.")).toBeInTheDocument();
    expect(c.queryByText(/\.\.$/)).toBeNull();
    expect(c.queryByRole("table")).toBeNull();
  });

  it("written off: the date comes from the stored writeOff.at, not today; single-digit day not padded", async () => {
    await writtenOff("2026-12-05T10:00:00.000Z", "Buyer cancelled");
    open("prd-000001");
    expect(await within(await card()).findByText("Written off by Sujith on 5 Dec 2026: Buyer cancelled.")).toBeInTheDocument();
  });
});

describe("placement and accessibility (§4.2)", () => {
  it("sits right after the Stage board, with an h2 and no alert role", async () => {
    open("prd-000001");
    const c = await card();
    await within(c).findByText("Pieces in work");
    const board = screen.getByRole("region", { name: "Stage board" });
    expect(board.nextElementSibling).toBe(c);
    expect(within(c).getByRole("heading", { level: 2, name: "Work in progress" })).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: "Work in progress" })).toHaveLength(1);
    expect(within(c).queryByRole("alert")).toBeNull();
  });

  it("closed and written-off sentences add no alert role either", async () => {
    await writtenOff("2026-12-19T10:00:00.000Z", "Style dropped");
    open("prd-000001");
    const c = await card();
    await within(c).findByText(/^Written off by/);
    expect(within(c).queryByRole("alert")).toBeNull();
  });
});

describe("no negative zero", () => {
  it("never shows −0 or -₹0 in the card (zero job work, zero stages, zero material)", async () => {
    open("prd-000002");
    const c = await card();
    await within(c).findByText("Pieces in work");
    expect(c.textContent).not.toMatch(/[-−]\s*₹?\s*0(\.00)?\b/);
    expect(c.textContent).not.toMatch(/-0\b/);
  });
});
