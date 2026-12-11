// S2.2.3 edges: list, new and view screens of adjustments and counts (plan S2.2.3, benchmark P1-1, ADR-032).
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AdjustmentDetail } from "./adjustments/adjustment-detail";
import { AdjustmentForm } from "./adjustments/adjustment-form";
import { AdjustmentsList } from "./adjustments/adjustments-list";
import { adjustmentRepo } from "./adjustments/data";
import { CountDetail } from "./counts/count-detail";
import { CountForm } from "./counts/count-form";
import { CountsList } from "./counts/counts-list";
import { countRepo, planCount } from "./counts/data";
import { ledgerRepo, useMovements } from "./ledger/data";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/stock/counts", useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  toast.success.mockClear();
  toast.error.mockClear();
});

const ALL = { pageSize: 100000 };
const FOUNDER = "usr-sujith";
const FINANCE = "usr-farah";
const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya"; // Bandra
const AUDITOR = "usr-anil";
const DESIGNER = "usr-kabir";
const SOURCING = "usr-aditi";
const READ_ONLY = "You can view this but not change it.";
const ACTIONS = ["Start counting", "Save progress", "Submit count", "Start review", "Reject and recount", "Approve count", "Cancel count"];

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const actionButtons = () => screen.queryAllByRole("button").map((b) => b.textContent?.trim() ?? "").filter((t) => ACTIONS.includes(t));
const choose = async (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const options = async (label: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  const list = await screen.findAllByRole("option");
  const names = list.map((o) => o.textContent ?? "");
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  return names;
};
const planAt = (locationId: string, counterId: string) =>
  planCount({ type: "section", locationId, zones: [], bins: [], dueDate: "2026-12-12", counterId, createdBy: FOUNDER });

/* ---------- counts list ---------- */

describe("Counts list", () => {
  it("shows the three seed counts, newest number first, with the difference only once submitted", async () => {
    as(FOUNDER, <CountsList />);
    const table = await screen.findByRole("table", { name: "3 of 3 counts" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual(["CNT-000003", "CNT-000002", "CNT-000001"]);
    expect(within(rows[1]).getByText("3")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Submitted")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Approved")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Planned")).toBeInTheDocument();
    expect(within(rows[0]).getByRole("link")).toHaveAttribute("href", "/stock/counts/view?id=cnt-seed-3");
  });

  it("a status chip with no counts shows the empty text", async () => {
    as(FOUNDER, <CountsList />);
    await screen.findByRole("table", { name: "3 of 3 counts" });
    fireEvent.click(screen.getByRole("radio", { name: "Cancelled" }));
    expect(await screen.findByText("No count matches this filter.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Approved" }));
    expect(await screen.findByRole("table", { name: "1 of 3 counts" })).toBeInTheDocument();
  });

  it("offers 'Plan a count' to founder, warehouse and store only", async () => {
    for (const [id, yes] of [[FOUNDER, true], [WAREHOUSE, true], [STORE, true], [FINANCE, false], [SOURCING, false], [AUDITOR, false], [DESIGNER, false]] as const) {
      const { unmount } = as(id, <CountsList />);
      await screen.findByRole("table", { name: /counts$/ });
      expect(!!screen.queryByRole("link", { name: "Plan a count" }), id).toBe(yes);
      unmount();
    }
  });
});

/* ---------- plan a count ---------- */

describe("Plan a count", () => {
  it("auditor, designer and finance see the read-only notice", async () => {
    for (const id of [AUDITOR, DESIGNER, FINANCE]) {
      const { unmount } = as(id, <CountForm />);
      expect(await screen.findByText(READ_ONLY), id).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Plan count" })).toBeNull();
      unmount();
    }
  });

  it("a store manager can only pick their own store", async () => {
    as(STORE, <CountForm />);
    await screen.findByRole("combobox", { name: "Place" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Place" })).toHaveTextContent("Mumbai Bandra store"));
    expect(await options("Place")).toEqual(["Mumbai Bandra store"]);
  });

  it("only warehouses and stores can be counted", async () => {
    as(FOUNDER, <CountForm />);
    await screen.findByRole("combobox", { name: "Place" });
    await waitFor(async () => expect((await options("Place")).length).toBeGreaterThan(1));
    const names = await options("Place");
    expect(names).toContain("Bhiwandi warehouse");
    expect(names).not.toContain("ENZI head office Mumbai");
    expect(names).not.toContain("Kavya Apparels Tiruppur");
  });

  it("an empty plan lists what is missing and plans nothing", async () => {
    as(FOUNDER, <CountForm />);
    const n = (await countRepo.list(ALL)).total;
    fireEvent.click(await screen.findByRole("button", { name: "Plan count" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Choose the place to count.");
    expect(alert).toHaveTextContent("Choose who counts.");
    expect((await countRepo.list(ALL)).total).toBe(n);
  });

  it("a store has no bins, so no zones are offered: the count is the whole place", async () => {
    as(STORE, <CountForm />);
    await screen.findByRole("combobox", { name: "Place" });
    expect(screen.queryByText("Zones to count")).toBeNull();
  });

  it("the warehouse offers its bin zones for a section count", async () => {
    as(WAREHOUSE, <CountForm />);
    await choose("Place", "Bhiwandi warehouse");
    expect(await screen.findByText("Zones to count")).toBeInTheDocument();
  });
});

/* ---------- count view ---------- */

describe("Count view: who sees which buttons", () => {
  it("auditor and designer see no action on any seed count", async () => {
    for (const id of [AUDITOR, DESIGNER]) {
      for (const c of ["cnt-seed-1", "cnt-seed-2", "cnt-seed-3"]) {
        const { unmount } = as(id, <CountDetail id={c} />);
        await screen.findByRole("heading", { level: 1, name: /CNT-/ });
        expect(actionButtons(), `${id} ${c}`).toEqual([]);
        unmount();
      }
    }
  });

  it("a store manager at another store's planned count sees no Start or Cancel", async () => {
    const khan = await planAt("loc-store-khan", WAREHOUSE);
    as(STORE, <CountDetail id={khan.id} />);
    await screen.findByRole("heading", { level: 1, name: khan.number });
    expect(actionButtons()).toEqual([]);
  });

  it("a store manager at their own planned count may start and cancel", async () => {
    as(STORE, <CountDetail id="cnt-seed-1" />);
    expect(await screen.findByRole("button", { name: "Start counting" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel count" })).toBeInTheDocument();
  });

  it("the warehouse counter of a submitted count cannot approve or reject it", async () => {
    as(WAREHOUSE, <CountDetail id="cnt-seed-2" />);
    await screen.findByRole("heading", { level: 1, name: "CNT-000002" });
    expect(actionButtons()).not.toContain("Approve count");
    expect(actionButtons()).not.toContain("Reject and recount");
  });

  it("finance can decide a submitted count but cannot start a planned one", async () => {
    const { unmount } = as(FINANCE, <CountDetail id="cnt-seed-2" />);
    expect(await screen.findByRole("button", { name: "Approve count" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject and recount" })).toBeInTheDocument();
    unmount();
    as(FINANCE, <CountDetail id="cnt-seed-1" />);
    await screen.findByRole("heading", { level: 1, name: "CNT-000001" });
    expect(screen.queryByRole("button", { name: "Start counting" })).toBeNull();
  });

  it("an approved count has no action for anyone", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-3" />);
    await screen.findByRole("heading", { level: 1, name: "CNT-000003" });
    expect(actionButtons()).toEqual([]);
    expect(screen.getByRole("heading", { name: "Result" })).toBeInTheDocument();
  });

  it("an unknown id says so", async () => {
    as(FOUNDER, <CountDetail id="cnt-nope" />);
    expect(await screen.findByText("We could not find this count.")).toBeInTheDocument();
  });
});

describe("Count view: blind sheet (AC: expected is hidden until review)", () => {
  it("starting freezes and shows only names and inputs, never the expected or a chip; blank vs 0 decides submit", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start counting" }));
    const inputs = await screen.findAllByLabelText(/^Counted /);
    expect(inputs.length).toBeGreaterThan(1);
    expect(screen.queryByRole("columnheader", { name: "Expected" })).toBeNull();
    expect(screen.queryByText(/^(Matched|Unmatched)$/)).toBeNull();
    for (const i of inputs) expect(i).toHaveValue(null);
    const frozen = (await countRepo.get("cnt-seed-1"))!;
    expect(frozen.status).toBe("counting");
    expect(frozen.frozenAt).toBeTruthy();

    // Every line 0 except the last left blank: submit is refused.
    inputs.slice(0, -1).forEach((i) => fireEvent.change(i, { target: { value: "0" } }));
    fireEvent.click(screen.getByRole("button", { name: "Save progress" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Progress saved."));
    expect(screen.queryByRole("columnheader", { name: "Expected" })).toBeNull();
    const saved = (await countRepo.get("cnt-seed-1"))!;
    expect(saved.lines[0].counted).toBe(0);
    expect(saved.lines.at(-1)!.counted).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Submit count" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Enter a counted quantity on every line before submitting."));
    expect((await countRepo.get("cnt-seed-1"))!.status).toBe("counting");

    fireEvent.change(inputs.at(-1)!, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit count" }));
    expect(await screen.findByRole("columnheader", { name: "Expected" })).toBeInTheDocument();
    expect((await countRepo.get("cnt-seed-1"))!.status).toBe("submitted");
  });

  it("a whitespace entry is blank, not 0", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start counting" }));
    const [first] = await screen.findAllByLabelText(/^Counted /);
    fireEvent.change(first, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save progress" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect((await countRepo.get("cnt-seed-1"))!.lines[0].counted).toBeUndefined();
  });

  it("a count of a place with no ready stock says there is nothing to count", async () => {
    const hq = await planAt("loc-hq", WAREHOUSE);
    as(FOUNDER, <CountDetail id={hq.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start counting" }));
    expect(await screen.findByText("Nothing to count.")).toBeInTheDocument();
    expect(screen.queryAllByLabelText(/^Counted /)).toEqual([]);
  });
});

describe("Count view: review (AC: variance with a Matched/Unmatched chip)", () => {
  it("shows expected, counted, signed variance and a chip per line, and the difference total", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    const table = await screen.findByRole("table", { name: /48 lines/ });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.filter((r) => within(r).queryByText("Unmatched"))).toHaveLength(2);
    // The table pages at 25 rows; the two unmatched lines sort first (sku-base-layer-…).
    expect(rows.filter((r) => within(r).queryByText("Matched"))).toHaveLength(rows.length - 2);
    const unmatched = rows.filter((r) => within(r).queryByText("Unmatched")).map((r) => r.textContent);
    expect(unmatched.some((t) => /10\s*8\s*-2/.test(t ?? ""))).toBe(true);
    expect(unmatched.some((t) => /5\s*6\s*\+1/.test(t ?? ""))).toBe(true);
    expect(screen.getByText("3 pieces")).toBeInTheDocument();
  });

  it("the 'movements since freeze' badge opens a side panel listing them", async () => {
    await ledgerRepo.append([
      { at: new Date().toISOString(), skuId: "sku-base-layer-navy-m", locationId: "loc-store-khan", state: "ready", ownerId: "co-in", qty: -2, kind: "transfer-out", by: "t" },
    ]);
    as(AUDITOR, <CountDetail id="cnt-seed-2" />);
    const badge = await screen.findByRole("button", { name: "1 movement since freeze" });
    expect(screen.getAllByRole("button", { name: /since freeze$/ })).toHaveLength(1);
    fireEvent.click(badge);
    const panel = await screen.findByRole("dialog", { name: "Movements since freeze" });
    expect(within(panel).getByText(/transfer out/i)).toBeInTheDocument();
    expect(within(panel).getByText("-2")).toBeInTheDocument();
  });

  it("no badge when nothing moved since the freeze", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    await screen.findByRole("table", { name: /48 lines/ });
    expect(screen.queryAllByRole("button", { name: /since freeze$/ })).toEqual([]);
  });
});

describe("Count view: approve and recount", () => {
  it("approve posts one count-correction per differing line, visible in the SKU history", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve count" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("2 lines differ");
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve and post" }));
    await waitFor(async () => expect((await countRepo.get("cnt-seed-2"))!.status).toBe("approved"));
    const posted = (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === "cnt-seed-2");
    expect(posted.map((m) => [m.skuId, m.qty]).sort()).toEqual([["sku-base-layer-navy-m", -2], ["sku-base-layer-navy-xl", 1]]);
    expect(posted.every((m) => m.kind === "count-correction" && m.refType === "count" && m.reason === "Stock taking results" && m.by === "Sujith")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve count" })).toBeNull());

    const { result } = renderHook(() => useMovements({ skuId: "sku-base-layer-navy-m", locationId: "loc-store-khan" }), { wrapper: AppProviders });
    await waitFor(() => expect(result.current.data?.[0]).toMatchObject({ kind: "count-correction", qty: -2, refId: "cnt-seed-2" }));
  });

  it("'Not yet' in the confirm posts nothing", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve count" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Not yet" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await ledgerRepo.list(ALL)).items.filter((m) => m.refId === "cnt-seed-2")).toEqual([]);
  });

  it("reject and recount sends only the ticked lines; un-ticking all disables it", async () => {
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    const boxes = await screen.findAllByRole("checkbox", { name: /^Recount / });
    expect(boxes).toHaveLength(2);
    boxes.forEach((b) => expect(b).toBeChecked());
    const box = (i: number) => screen.getAllByRole("checkbox", { name: /^Recount / })[i];
    fireEvent.click(box(0));
    fireEvent.click(box(1));
    await waitFor(() => expect(screen.getAllByRole("checkbox", { name: /^Recount / }).every((b) => !(b as HTMLInputElement).checked)).toBe(true));
    expect(screen.getByRole("button", { name: "Reject and recount" })).toBeDisabled();
    fireEvent.click(box(0));
    fireEvent.click(screen.getByRole("button", { name: "Reject and recount" }));
    await waitFor(async () => expect((await countRepo.get("cnt-seed-2"))!.status).toBe("recount-requested"));
    const parent = (await countRepo.get("cnt-seed-2"))!;
    const child = (await countRepo.get(parent.recountId!))!;
    expect(child).toMatchObject({ status: "planned", parentId: "cnt-seed-2", number: "CNT-000004" });
    expect(child.lines).toHaveLength(1);
    expect(child.lines[0].counted).toBeUndefined();
    expect((await ledgerRepo.list(ALL)).items.filter((m) => m.refId === "cnt-seed-2")).toEqual([]);
  });

  it("a recount links back to its parent and the parent to it", async () => {
    await countRepo.update("cnt-seed-2", { status: "recount-requested" });
    const child = await countRepo.create({ ...(await countRepo.get("cnt-seed-2"))!, number: "CNT-000004", status: "planned", parentId: "cnt-seed-2", frozenAt: undefined, submittedAt: undefined, lines: [] });
    await countRepo.update("cnt-seed-2", { recountId: child.id });
    const { unmount } = as(FOUNDER, <CountDetail id={child.id} />);
    expect(await screen.findByRole("link", { name: "CNT-000002" })).toHaveAttribute("href", "/stock/counts/view?id=cnt-seed-2");
    unmount();
    as(FOUNDER, <CountDetail id="cnt-seed-2" />);
    expect(await screen.findByRole("link", { name: "CNT-000004" })).toBeInTheDocument();
  });
});

/* ---------- adjustments ---------- */

describe("Adjustments list", () => {
  it("shows the two seed adjustments newest first with signed net pieces", async () => {
    as(FOUNDER, <AdjustmentsList />);
    const table = await screen.findByRole("table", { name: "2 adjustments" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual(["ADJ-000002", "ADJ-000001"]);
    expect(within(rows[0]).getByText("+2")).toBeInTheDocument();
    expect(within(rows[1]).getByText("-1")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Found")).toBeInTheDocument();
  });

  it("offers 'New adjustment' to head office only", async () => {
    for (const [id, yes] of [[FOUNDER, true], [SOURCING, true], [FINANCE, true], [WAREHOUSE, false], [STORE, false], [AUDITOR, false], [DESIGNER, false]] as const) {
      const { unmount } = as(id, <AdjustmentsList />);
      await screen.findByRole("table", { name: "2 adjustments" });
      expect(!!screen.queryByRole("link", { name: "New adjustment" }), id).toBe(yes);
      unmount();
    }
  });
});

describe("Adjustment view", () => {
  it("shows the reason, note, line and who posted it", async () => {
    as(AUDITOR, <AdjustmentDetail id="adj-seed-1" />);
    expect(await screen.findByRole("heading", { level: 1, name: "ADJ-000001" })).toBeInTheDocument();
    expect(screen.getByText("Water mark found when unpacking")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "1 lines" });
    expect(within(table).getByText("-1")).toBeInTheDocument();
    expect(within(table).getByText("Mumbai Bandra store")).toBeInTheDocument();
    expect(within(table).getByText("No bin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit|delete/i })).toBeNull();
  });

  it("an unknown id says so", async () => {
    as(FOUNDER, <AdjustmentDetail id="adj-nope" />);
    expect(await screen.findByText("We could not find this adjustment.")).toBeInTheDocument();
  });
});

describe("New adjustment", () => {
  it("warehouse, store, auditor and designer see the read-only notice", async () => {
    for (const id of [WAREHOUSE, STORE, AUDITOR, DESIGNER]) {
      const { unmount } = as(id, <AdjustmentForm />);
      expect(await screen.findByText(READ_ONLY), id).toBeInTheDocument();
      unmount();
    }
  });

  it("a blank line lists what is missing and posts nothing", async () => {
    as(FOUNDER, <AdjustmentForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Post adjustment" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Choose a SKU and a place on every line.");
    expect(alert).toHaveTextContent("Every line needs a quantity other than zero.");
    expect((await adjustmentRepo.list(ALL)).total).toBe(2);
  });

  it("a data correction with a whitespace note is refused", async () => {
    as(FINANCE, <AdjustmentForm />);
    await choose("Reason", "Data correction");
    fireEvent.change(await screen.findByLabelText("Note (required)"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A data correction needs a note saying what was wrong.");
  });

  it("offers warehouses and stores only as places", async () => {
    as(FOUNDER, <AdjustmentForm />);
    await screen.findByRole("combobox", { name: "Place" });
    await waitFor(async () => expect((await options("Place")).length).toBeGreaterThan(1));
    const names = await options("Place");
    expect(names).toContain("Bhiwandi warehouse");
    expect(names).toContain("Mumbai Bandra store");
    expect(names).not.toContain("ENZI head office Mumbai");
    expect(names).not.toContain("Kavya Apparels Tiruppur");
  });

  it("taking more than is there shows the guard's sentence and leaves no record; then a valid line posts", async () => {
    as(FOUNDER, <AdjustmentForm />);
    await choose("SKU", /PACE-TEE-BONE-M$/i);
    await choose("Place", "Mumbai Bandra store");
    fireEvent.change(screen.getByLabelText("Pieces (+ or -)"), { target: { value: "-999" } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Not enough stock/);
    expect((await adjustmentRepo.list(ALL)).total).toBe(2);
    expect(push).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Pieces (+ or -)"), { target: { value: "-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/adjustments\/view\?id=adj-/)));
    const saved = (await adjustmentRepo.list(ALL)).items.find((a) => a.number === "ADJ-000003")!;
    expect(saved.lines[0]).toMatchObject({ skuId: "sku-pace-tee-bone-m", locationId: "loc-store-bandra", ownerId: "co-in", qty: -1 });
    expect(saved.by).toBe("Sujith");
  });
});
