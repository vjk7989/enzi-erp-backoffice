// E33.8 edges: a claim raised from a short or damaged receipt (docs/bmad/epics/e33-incoming-shipments.md, R12-R16).
import type { Receipt, ReceiptLine } from "@enzi/domain/procurement/receipt";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimRepo } from "../../money/claims/data";
import { loadPostingData, pendingPostings } from "../../money/posting";
import { ledgerRepo } from "../../stock/ledger/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });
beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const ALL = { pageSize: 100_000 };
const FINANCE = "usr-farah";
const GRN18 = "rcp-000018"; // 303 shipped, 300 good, 1 damaged, on PO-IN-000225 at 95 a piece
const PO_225 = "po-in-000225";
const PO_218 = "po-in-000218"; // Ember jersey

const claims = async () => (await claimRepo.list(ALL)).items;
const dialog = () => within(screen.getByRole("dialog"));
const type = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(dialog().getByRole("button", { name: "Save claim" }));
const openClaim = async (id: string, user = FINANCE) => {
  const page = renderAs(<ReceiptDetail id={id} />, user);
  fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
  return page;
};
const line = (over: Partial<ReceiptLine>): ReceiptLine => ({ poLineId: "po-in-000218-l1", materialId: "mat-jer-ember", uom: "m", qty: 100, qc: "awaiting-inspection", ...over });
const receiptOn218 = (lines: ReceiptLine[], over: Partial<Receipt> = {}) =>
  receiptRepo.create({ number: "GRN-000900", status: "posted", poId: PO_218, locationId: "loc-bhiwandi", receivedOn: "2026-12-10", receivedBy: "x", notes: "", lines, history: [], ...over });

describe("the suggested value (R13)", () => {
  it("takes the discount of the order line off: 3 pieces at 95 less 10% is 256.50", async () => {
    const po = (await poRepo.get(PO_225))!;
    await poRepo.update(PO_225, { lines: po.lines.map((l) => ({ ...l, discountPct: 10 })) });
    await openClaim(GRN18);
    expect(dialog().getByLabelText("Value claimed (INR)")).toHaveValue(256.5);
  });

  it("adds the lines up, each at its own rate and rounded to the cent, in the order's currency and for the order's company", async () => {
    const po = (await poRepo.get(PO_218))!;
    const first = po.lines[0]!;
    await poRepo.update(PO_218, {
      companyId: "co-sg",
      currency: "EUR",
      fxRate: 90,
      lines: [
        { ...first, rate: 10.01, discountPct: 2.5 },
        { ...first, id: "l2", rate: 4.5 },
        { ...first, id: "l3", rate: 1000 },
      ],
    });
    const rc = await receiptOn218([
      line({ shippedQty: 103 }), // 3 short: 3 x 9.75975 = 29.27925, so 29.28
      line({ poLineId: "l2", shippedQty: 103, damagedQty: 2 }), // 1 short and 2 damaged: 13.50
      line({ poLineId: "l3", shippedQty: 100 }), // all there
    ]);
    await openClaim(rc.id);
    expect(dialog().getByLabelText("Value claimed (EUR)")).toHaveValue(42.78);
    type(/^Against/, "Sea Insurer");
    save();
    await screen.findByText("CLM-000001");
    expect(await claims()).toMatchObject([{ companyId: "co-sg", currency: "EUR", value: 42.78 }]);
  });

  it.each([
    // 104.5 - 100 - 1.5 = 3 short, so 4.5 m at 340; in kilos it would be about 333
    ["ordered in metres, kept in kilos", { uom: "m" as const, rate: 340 }, { qty: 100, shippedQty: 104.5, damagedQty: 1.5, stock: { qty: 21.739, uom: "kg" as const } }, 1530],
    // 52.25 - 50 - 0.75 = 1.5 short, so 2.25 kg at 460
    ["ordered in kilos, kept in metres", { uom: "kg" as const, rate: 460 }, { qty: 50, shippedQty: 52.25, damagedQty: 0.75, stock: { qty: 230, uom: "m" as const } }, 1035],
  ])("stays in the order's unit and rate: %s", async (_, orderLine, received, value) => {
    const po = (await poRepo.get(PO_218))!;
    await poRepo.update(PO_218, { lines: [{ ...po.lines[0]!, ...orderLine }] });
    const rc = await receiptOn218([line({ uom: orderLine.uom, ...received })]);
    await openClaim(rc.id);
    expect(dialog().getByLabelText("Value claimed (INR)")).toHaveValue(value);
  });

  it("damaged goods without a dispatch count can be claimed: 2 m at 340 is 680", async () => {
    const rc = await receiptOn218([line({ damagedQty: 2 })]);
    await openClaim(rc.id);
    expect(dialog().getByLabelText("Value claimed (INR)")).toHaveValue(680);
  });
});

describe("when there is no claim card", () => {
  it.each([
    ["all that was sent came", { shippedQty: 100, damagedQty: 0 }, "posted" as const],
    ["more came than was sent", { shippedQty: 99, damagedQty: 0 }, "posted" as const],
    ["a draft that is short", { shippedQty: 110, damagedQty: 1 }, "draft" as const],
  ])("%s", async (_, received, status) => {
    const rc = await receiptOn218([line(received)], { status });
    // the card reads the claims as soon as it is on the page, before it shows anything
    const read = vi.spyOn(claimRepo, "list");
    const page = renderAs(<ReceiptDetail id={rc.id} />, FINANCE);
    await screen.findByRole("link", { name: "PO-IN-000218" });
    expect(screen.queryByRole("heading", { name: "Claim" })).toBeNull();
    expect(read).not.toHaveBeenCalled();
    page.unmount();
    // the same receipt, posted and one metre short, does get it
    await receiptRepo.update(rc.id, { status: "posted", lines: [line({ shippedQty: 101 })] });
    renderAs(<ReceiptDetail id={rc.id} />, FINANCE);
    await screen.findByRole("heading", { name: "Claim" });
    expect(read).toHaveBeenCalled();
  });
});

describe("raising it", () => {
  it("needs the carrier when no arrival names one; a double click saves one claim, and stock, books and receipt stay as they were", async () => {
    const before = { moves: (await ledgerRepo.list(ALL)).items, receipt: await receiptRepo.get(GRN18), drafts: pendingPostings(await loadPostingData()).drafts.length };
    await openClaim(GRN18);
    expect(dialog().getByLabelText(/^Against/)).toHaveValue("");
    save();
    expect(await dialog().findByRole("alert")).toHaveTextContent("Say who the claim is against.");
    expect(await claims()).toEqual([]);

    type(/^Against/, "Gati");
    await waitFor(() => expect(dialog().getByRole("button", { name: "Save claim" })).toBeEnabled());
    save();
    save();
    await screen.findByText("CLM-000001");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await claims()).toMatchObject([
      { source: { type: "receipt", id: GRN18 }, companyId: "co-in", currency: "INR", value: 285, against: "Gati", about: "Receipt GRN-000018: 2 short, 1 damaged.", status: "open" },
    ]);
    expect(screen.queryByRole("button", { name: "Raise a claim" })).toBeNull();
    expect({ moves: (await ledgerRepo.list(ALL)).items, receipt: await receiptRepo.get(GRN18), drafts: pendingPostings(await loadPostingData()).drafts.length }).toEqual(before);
  });

  it("proposes the carrier of the arrival", async () => {
    await receiptRepo.update(GRN18, { arrivalId: "arr-seed-2" });
    renderAs(<ReceiptDetail id={GRN18} />, FINANCE);
    await screen.findByRole("link", { name: "ARR-000002" });
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(dialog().getByLabelText(/^Against/)).toHaveValue("Gati");
  });

  it.each([
    ["claimed", "claimed"],
    ["written-off", "written off"],
  ] as const)("an old %s status stays on the receipt beside the new claim with its value", async (claim, text) => {
    await receiptRepo.update(GRN18, { claim });
    await openClaim(GRN18);
    type(/^Against/, "Gati");
    type("Value claimed (INR)", "250");
    save();
    await screen.findByText("CLM-000001");
    expect(await claims()).toMatchObject([{ value: 250, status: "open" }]);
    expect(screen.getByText("Carrier claim").nextElementSibling).toHaveTextContent(text);
    expect((await receiptRepo.get(GRN18))!.claim).toBe(claim);
  });
});

it("rights on the receipt page: sourcing, finance and the founder raise; finance and the founder record money", async () => {
  const names = () => ["Raise a claim", "Record money", "Close without money"].filter((name) => screen.queryByRole("button", { name }) !== null);
  const seenBy = async (user: string, text: string) => {
    const page = renderAs(<ReceiptDetail id={GRN18} />, user);
    await screen.findByText(text);
    const seen = names();
    page.unmount();
    return seen;
  };
  const users = ["usr-sujith", FINANCE, "usr-aditi", "usr-rajesh", "usr-meera", "usr-anil"];
  for (const user of users) expect(await seenBy(user, "No claim is open."), user).toEqual(["usr-sujith", FINANCE, "usr-aditi"].includes(user) ? ["Raise a claim"] : []);

  const page = await openClaim(GRN18, "usr-aditi");
  type(/^Against/, "Gati");
  save();
  await screen.findByText("CLM-000001");
  page.unmount();
  for (const user of users) expect(await seenBy(user, "CLM-000001"), user).toEqual(["usr-sujith", FINANCE].includes(user) ? ["Record money", "Close without money"] : []);
});
