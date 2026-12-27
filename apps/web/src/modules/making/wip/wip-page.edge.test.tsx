// E19.3 edges: Making › Work in progress and the founder write-off dialog (spec e19 §2.1 R1-R4, §2.3 R10-R15, §4.1, E19.3 AC 1-6).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { receiptRepo } from "../../buying/receipts/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { productionOrderRepo } from "../production-orders/data";
import { WipPage } from "./wip-page";

const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const ALL_MOVES = { pageSize: 100_000 };
const as = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<WipPage />, { wrapper: AppProviders });
};
const rowOf = async (n: string) => (await screen.findByRole("link", { name: n })).closest("tr")!;
const fact = (label: string) => screen.getAllByText(label).find((e) => e.tagName === "DT")!.nextSibling as HTMLElement;
const moves = async () => (await ledgerRepo.list(ALL_MOVES)).items;
const movesOf = async (orderId: string) => (await moves()).filter((m) => m.refId === orderId);

/** Opens the PRD-000001 dialog as the founder. */
const openDialog = async () => {
  as("usr-sujith");
  await rowOf("PRD-000001");
  fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000001" }));
  return screen.findByRole("dialog");
};
/** The qty the dialog says is at the factory for a material line. */
const atFactory = (dialog: HTMLElement, name: string) => {
  const t = within(dialog).getByText(new RegExp(`^${name} at the factory:`)).textContent!;
  return Number(t.replace(/^.*: /, "").replace(/[^\d.]/g, ""));
};
const reason = (dialog: HTMLElement, v: string) => fireEvent.change(within(dialog).getByLabelText("Why is it written off?"), { target: { value: v } });
const back = (dialog: HTMLElement, materialId: string, v: string) =>
  fireEvent.change(dialog.querySelector(`#wo-back-${materialId}`)!, { target: { value: v } });
const go = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Write off" }));
const expectNothingSaved = async (before: number) => {
  expect((await moves()).length).toBe(before);
  const o = await productionOrderRepo.get("prd-000001");
  expect(o?.status).toBe("in-production");
  expect(o?.writeOff).toBeUndefined();
  expect(o?.history.some((h) => / wrote off /.test(h.text))).toBe(false);
  expect(toast).not.toHaveBeenCalled();
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  toast.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 19, 12, 0, 0));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// 60 kg of Ember jersey: 1,080 m at 312 = 336,960.00 over 234.783 kg = 1,435.20 a kilo.
describe("WIP rows and totals (R1, R4, AC 2)", () => {
  it("E40.1 R5: when the receipt has no stock figure the cost stays 312 per unit, so only the kilos moved it", async () => {
    const rc = (await receiptRepo.list(ALL_MOVES)).items.find((x) => x.number === "GRN-000001")!;
    await receiptRepo.update(rc.id, { lines: rc.lines.map(({ stock: _, ...l }) => l) });
    as("usr-sujith");
    await rowOf("PRD-000001");
    expect(fact("Material at factories")).toHaveTextContent("₹18,720.00");
  });

  it("R4: a non-co-in open order shows 'Not valued (Singapore book)' and stays out of the totals", async () => {
    await productionOrderRepo.update("prd-000004", { status: "in-production", closeOut: undefined } as never);
    as("usr-sujith");
    const r = within(await rowOf("PRD-000004"));
    expect(r.getByText("Not valued (Singapore book)")).toBeInTheDocument();
    expect(fact("Material at factories")).toHaveTextContent("₹86,112.00");
    expect(fact("Total")).toHaveTextContent("₹86,112.00");
    expect(screen.queryByText(/\(PRD-000004\)\.$/)).not.toBeInTheDocument();
  });

  it("an order with two unvalued materials lists both on one line, in component order", async () => {
    as("usr-sujith");
    expect(await screen.findByText("No cost yet: French terry 280 gsm, Cotton drawcord 140 cm (PRD-000002).")).toBeInTheDocument();
  });

  it("a closed order is not listed and leaves the totals", async () => {
    await productionOrderRepo.update("prd-000001", { status: "closed" } as never);
    as("usr-sujith");
    await rowOf("PRD-000002");
    expect(screen.queryByRole("link", { name: "PRD-000001" })).not.toBeInTheDocument();
    expect(fact("Material at factories")).toHaveTextContent("₹0.00");
    expect(screen.queryByText(/\(PRD-000001\)\.$/)).not.toBeInTheDocument();
  });

  it("the Total fact is material + job work", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    expect(fact("Job work")).toHaveTextContent("₹0.00");
    expect(fact("Total")).toHaveTextContent("₹86,112.00");
  });
});

describe("stuck boundary (R11)", () => {
  // Seed at 2026-12-19: PRD-000003 is 11 days idle, PRD-000001/2 are 8.
  it("idle = N is stuck, N + 1 is not", async () => {
    as("usr-sujith");
    await rowOf("PRD-000003");
    const days = screen.getByLabelText("Stuck after (days)");
    fireEvent.change(days, { target: { value: "11" } });
    expect(screen.getAllByText("Stuck")).toHaveLength(1);
    expect(within(await rowOf("PRD-000003")).getByText("Stuck")).toBeInTheDocument();
    fireEvent.change(days, { target: { value: "12" } });
    expect(screen.queryByText("Stuck")).not.toBeInTheDocument();
  });

  it("N = 8 marks all three seed orders, N = 9 only PRD-000003", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    const days = screen.getByLabelText("Stuck after (days)");
    fireEvent.change(days, { target: { value: "8" } });
    expect(screen.getAllByText("Stuck")).toHaveLength(3);
    fireEvent.change(days, { target: { value: "9" } });
    expect(screen.getAllByText("Stuck")).toHaveLength(1);
  });

  it("the days are trimmed before the check", async () => {
    as("usr-sujith");
    await rowOf("PRD-000003");
    fireEvent.change(screen.getByLabelText("Stuck after (days)"), { target: { value: " 11 " } });
    expect(screen.queryByText("Enter the days as a whole number, 1 or more.")).not.toBeInTheDocument();
    expect(screen.getAllByText("Stuck")).toHaveLength(1);
  });

  it.each(["", "-1", "1.5", "8x"])("N = %j is refused and no row shows the Stuck pill", async (bad) => {
    as("usr-sujith");
    await rowOf("PRD-000003");
    fireEvent.change(screen.getByLabelText("Stuck after (days)"), { target: { value: bad } });
    expect(screen.getByText("Enter the days as a whole number, 1 or more.")).toBeInTheDocument();
    expect(screen.queryByText("Stuck")).not.toBeInTheDocument();
  });

  it("with Stuck only and an invalid N, the refusal shows and no order is marked stuck", async () => {
    as("usr-sujith");
    await rowOf("PRD-000003");
    fireEvent.change(screen.getByLabelText("Stuck after (days)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("combobox", { name: "Show" }));
    fireEvent.click(await screen.findByRole("option", { name: "Stuck only" }));
    await rowOf("PRD-000003");
    fireEvent.change(screen.getByLabelText("Stuck after (days)"), { target: { value: "0" } });
    expect(screen.getByText("Enter the days as a whole number, 1 or more.")).toBeInTheDocument();
    expect(screen.queryByText("Stuck")).not.toBeInTheDocument();
  });
});

describe("the write-off dialog (R13, R14, §4.1)", () => {
  it("defaults Back to 0 (Written off = at the factory) and the place to the PO's Deliver-to", async () => {
    const dialog = await openDialog();
    expect(dialog.querySelector<HTMLInputElement>("#wo-back-mat-jer-ember")!.value).toBe("0");
    const kg = atFactory(dialog, "Single jersey 180 gsm");
    expect(kg).toBeGreaterThan(0);
    expect(kg).toBeLessThanOrEqual(60);
    expect(within(dialog).getByRole("combobox", { name: "Back to" })).toHaveTextContent("Bhiwandi warehouse");
  });

  it("offers ENZI places only: never the factory's own place or a mill", async () => {
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Back to" }));
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toContain("Bhiwandi warehouse");
    expect(names).not.toContain("Kavya Apparels Tiruppur");
    expect(names).not.toContain("Shree Textiles Surat");
  });

  it("back = at factory leaves 0 written off and moves it all to the place, with no consumption", async () => {
    const dialog = await openDialog();
    const kg = atFactory(dialog, "Single jersey 180 gsm");
    back(dialog, "mat-jer-ember", String(kg));
    expect(within(dialog).getAllByText(/^Written off:/)[0]).toHaveTextContent(/Written off: 0\b/);
    reason(dialog, "Style dropped");
    go(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PRD-000001 is written off. Post it from Money › Overview."));
    const jer = (await movesOf("prd-000001")).filter((m) => m.skuId === "mat-jer-ember");
    expect(jer.filter((m) => m.kind === "consumption")).toHaveLength(0);
    expect(jer.find((m) => m.kind === "transfer-out")).toMatchObject({ locationId: "loc-kavya", qty: -kg, refType: "production-order" });
    expect(jer.find((m) => m.kind === "transfer-in")).toMatchObject({ locationId: "loc-bhiwandi", qty: kg, state: "ready", refType: "production-order" });
    const o = await productionOrderRepo.get("prd-000001");
    expect(o?.writeOff?.written.find((w) => w.materialId === "mat-jer-ember")?.qty).toBe(0);
  });

  it("back with decimals: the live text and the stored write-off follow it", async () => {
    const dialog = await openDialog();
    const kg = atFactory(dialog, "Single jersey 180 gsm");
    back(dialog, "mat-jer-ember", "12.5");
    expect(within(dialog).getByText(new RegExp(`^Written off: ${String(kg - 12.5).replace(".", "\\.")} kg$`))).toBeInTheDocument();
    reason(dialog, "Style dropped");
    go(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    const o = await productionOrderRepo.get("prd-000001");
    expect(o?.writeOff?.back.find((b) => b.materialId === "mat-jer-ember")?.qty).toBe(12.5);
    expect(o?.writeOff?.written.find((b) => b.materialId === "mat-jer-ember")?.qty).toBeCloseTo(kg - 12.5, 3);
    const c = (await movesOf("prd-000001")).find((m) => m.skuId === "mat-jer-ember" && m.kind === "consumption");
    expect(c).toMatchObject({ reason: "Written off PRD-000001", locationId: "loc-kavya" });
    expect(c!.qty).toBeCloseTo(-(kg - 12.5), 3);
  });

  it.each(["-1", "", "abc"])("Back = %j is refused and nothing is saved", async (v) => {
    const dialog = await openDialog();
    const before = (await moves()).length;
    reason(dialog, "Style dropped");
    back(dialog, "mat-jer-ember", v);
    go(dialog);
    expect(await within(dialog).findByText("Enter what comes back as a number, zero or more.")).toBeInTheDocument();
    await expectNothingSaved(before);
  });

  it("a whitespace-only reason is refused and nothing is saved", async () => {
    const dialog = await openDialog();
    const before = (await moves()).length;
    reason(dialog, "   ");
    go(dialog);
    expect(await within(dialog).findByText("Say why the work in progress is written off.")).toBeInTheDocument();
    await expectNothingSaved(before);
  });

  it("a ledger refusal writes nothing to the order and shows its sentence", async () => {
    const dialog = await openDialog();
    const before = (await moves()).length;
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("Not enough Single jersey 180 gsm at Kavya Apparels Tiruppur."));
    reason(dialog, "Style dropped");
    go(dialog);
    expect(await within(dialog).findByText("Not enough Single jersey 180 gsm at Kavya Apparels Tiruppur.")).toBeInTheDocument();
    await expectNothingSaved(before);
    // The open modal hides the table from the accessibility tree.
    expect(screen.getByRole("link", { name: "PRD-000001", hidden: true })).toBeInTheDocument();
  });

  it("a double click appends the ledger once and writes one history line", async () => {
    const dialog = await openDialog();
    const append = vi.spyOn(ledgerRepo, "append");
    reason(dialog, "Style dropped");
    go(dialog);
    go(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(append).toHaveBeenCalledTimes(1);
    const o = await productionOrderRepo.get("prd-000001");
    expect(o?.history.filter((h) => / wrote off /.test(h.text))).toHaveLength(1);
  });

  it("Cancel closes the dialog and writes nothing", async () => {
    const dialog = await openDialog();
    const before = (await moves()).length;
    reason(dialog, "Style dropped");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await expectNothingSaved(before);
  });
});

describe("after a write-off (R15)", () => {
  it("the order is closed with writeOff and the history line '<name> wrote off PRD-…: <reason>.'", async () => {
    const dialog = await openDialog();
    reason(dialog, "Style dropped");
    go(dialog);
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    const o = await productionOrderRepo.get("prd-000001");
    expect(o?.status).toBe("closed");
    expect(o?.writeOff).toMatchObject({ reason: "Style dropped", toLocationId: "loc-bhiwandi", by: "Sujith" });
    expect(o?.history.at(-1)?.text).toBe("Sujith wrote off PRD-000001: Style dropped.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("who sees the Write-off button (R12, AC 4)", () => {
  it.each(["usr-farah", "usr-anil", "usr-kabir", "usr-meera"])("%s (not the founder) has no Write-off button", async (user) => {
    as(user);
    await rowOf("PRD-000001");
    expect(screen.queryByRole("button", { name: /^Write off/ })).not.toBeInTheDocument();
  });

  it("the founder has one Write-off button per open order", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    expect(screen.getAllByRole("button", { name: /^Write off PRD-/ }).map((b) => b.textContent)).toEqual(["Write off PRD-000001", "Write off PRD-000002", "Write off PRD-000003"]);
  });
});

describe("write-off after a row moved or went away (E38.3)", () => {
  it("each button opens and writes off its own order", async () => {
    as("usr-sujith");
    await rowOf("PRD-000001");
    const first = screen.getByRole("button", { name: "Write off PRD-000001" });
    const days = screen.getByLabelText("Stuck after (days)");
    fireEvent.change(days, { target: { value: "8" } });
    fireEvent.click(screen.getByRole("combobox", { name: "Show" }));
    fireEvent.click(await screen.findByRole("option", { name: "Stuck only" }));
    // PRD-000003 is idle longest, so it moves to the top.
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Write off PRD-/ }).map((b) => b.textContent)).toEqual(["Write off PRD-000003", "Write off PRD-000001", "Write off PRD-000002"]));
    expect(screen.getByRole("button", { name: "Write off PRD-000001" })).toBe(first);

    fireEvent.click(first);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Write off PRD-000001")).toBeInTheDocument();
    reason(dialog, "Factory closed");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Back to" }));
    fireEvent.click((await screen.findAllByRole("option"))[0]!);
    go(dialog);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    expect((await productionOrderRepo.get("prd-000001"))?.status).toBe("closed");
    for (const id of ["prd-000002", "prd-000003"]) expect((await productionOrderRepo.get(id))?.writeOff).toBeUndefined();

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Write off PRD-000002" }));
    expect(within(await screen.findByRole("dialog")).getByText("Write off PRD-000002")).toBeInTheDocument();
  });
});
