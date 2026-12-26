// E32.8 edges: when "Open corrective action" shows on a receipt, what it fills in, and the way back. The basics are in receipt-action.test.tsx.
import { localToday } from "@enzi/domain/dates";
import type { NewMovement, StockState } from "@enzi/domain/stock/ledger";
import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NewActionPage from "@/app/(console)/making/actions/new/page";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { returnRepo } from "@/src/modules/buying/returns/data";
import { actionRepo } from "@/src/modules/making/actions/data";
import { ActionDetail } from "@/src/modules/making/actions/detail";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(nav.query), notFound: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const QC = "usr-meera";
const SKU = "sku-flex-jogger-charcoal-";
const NAME = { name: "Open corrective action" };

beforeEach(() => {
  localStorage.clear();
  nav.query = "";
  nav.push.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

const row = (refId: string, size: string, state: StockState, qty: number, o: Partial<NewMovement> = {}): NewMovement => ({
  at: "2026-12-20T09:00:00.000Z", by: "Meera", skuId: SKU + size, locationId: "loc-bhiwandi", ownerId: "co-in", state, kind: "state-change", refType: "receipt", refId, qty, ...o,
});
const receiptLike = async (status: "draft" | "posted") => {
  const { id: _, createdAt: _c, updatedAt: _u, ...like } = (await receiptRepo.get("rcp-000018"))!;
  return receiptRepo.create({ ...like, status, number: "GRN-009001", lines: [{ poLineId: "po-in-000225-l1", materialId: "mat-gar-drift-jogger", uom: "pcs", qty: 10, qc: "awaiting-inspection", sizes: [{ size: "M", qty: 10 }] }] });
};
/** A posted receipt of 10 M with pieces in this state. */
const planted = async (state: "held" | "rejected", qty: number) => {
  const r = await receiptLike("posted");
  await ledgerRepo.append([row(r.id, "m", "awaiting-inspection", 10, { kind: "receipt" }), row(r.id, "m", "awaiting-inspection", -qty), row(r.id, "m", state, qty, { defectTypeId: "def-stain" })]);
  return r;
};
/** `qty` of them leave on a goods return for the receipt. */
const sendBack = async (receiptId: string, state: "held" | "rejected", qty: number) => {
  const { id: _, createdAt: _c, updatedAt: _u, ...grt } = (await returnRepo.get("ret-grt-1"))!;
  const lines = [{ poLineId: "po-in-000225-l1", materialId: "mat-gar-drift-jogger", description: "Joggers", qty, uom: "pcs" as const, rate: 100, taxPct: 5 }];
  const note = await returnRepo.create({ ...grt, number: "GRT-009001", status: "sent", poId: "po-in-000225", receiptId, lines });
  await ledgerRepo.append([row(note.id, "m", state, -qty, { kind: "supplier-return", refType: "return-note" })]);
};
/** Opens the receipt and waits until the button is there, or until it has had time to go. */
const offered = async (id: string, want: boolean) => {
  const view = renderAs(<ReceiptDetail id={id} />, QC);
  await screen.findByRole("link", { name: /^Open PO-/ });
  if (want) await screen.findByRole("link", NAME);
  else {
    await new Promise((done) => setTimeout(done, 300)); // the ledger, returns and defect types load after the page
    expect(screen.queryByRole("link", NAME)).toBeNull();
  }
  view.unmount();
};

describe("edge: Open corrective action on a receipt (E32.8)", () => {
  it("names a defect once when held and rejected pieces share it, and carries through to an action that leads back", async () => {
    await ledgerRepo.append(
      ([["xs", "held", "def-stain"], ["xs", "rejected", "def-stain"], ["m", "rejected", "def-uneven-hem"]] as const).flatMap(([size, state, defectTypeId]) => [
        row("rcp-000018", size, "awaiting-inspection", -2),
        row("rcp-000018", size, state, 2, { defectTypeId }),
      ]),
    );
    let view = renderAs(<ReceiptDetail id="rcp-000018" />, QC);
    const link = await screen.findByRole("link", NAME);
    await waitFor(() => expect(link.getAttribute("href")).toContain("hem"));
    nav.query = link.getAttribute("href")!.split("?")[1]!;
    const [number, names] = new URLSearchParams(nav.query).get("problem")!.split(": ");
    expect([number, names!.split(", ").sort()]).toEqual(["GRN-000018", ["Stain or dirt mark", "Uneven hem"]]);
    view.unmount();

    view = renderAs(<NewActionPage />, QC);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Kavya Apparels Tiruppur"));
    fireEvent.click(screen.getByRole("combobox", { name: "Owner" }));
    fireEvent.click(await screen.findByRole("option", { name: "Aditi Rao" }));
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: localToday() } });
    fireEvent.click(screen.getByRole("button", { name: "Open action" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const made = (await actionRepo.list({ pageSize: 1000 })).items.find((a) => a.source?.id === "rcp-000018")!;
    expect(made).toMatchObject({ supplierId: "sup-kavya", source: { type: "receipt" } });
    view.unmount();

    renderAs(<ActionDetail id={made.id} />, QC);
    expect((await screen.findByRole("link", { name: "Goods receipt" })).getAttribute("href")).toBe("/buying/receipts/view?id=rcp-000018");
  });

  it("seeded held goods without a reason give the number alone; once they pass, the button goes", async () => {
    const view = renderAs(<ReceiptDetail id="rcp-000018" />, QC);
    const href = (await screen.findByRole("link", NAME)).getAttribute("href")!;
    expect(new URLSearchParams(href.split("?")[1]).get("problem")).toBe("GRN-000018");
    view.unmount();
    // as the release writes it: out of the bin first, then the decision
    const bin = { kind: "bin-move", refType: "bin-move" } as const;
    await ledgerRepo.append([row("rel", "xl", "held", -40, { ...bin, binId: "R-01-01" }), row("rel", "xl", "held", 40, bin), row("rcp-000018", "xl", "held", -40), row("rcp-000018", "xl", "ready", 40)]);
    await offered("rcp-000018", false);
  });

  it("rejected pieces sent back do not count: 2 of 3 gone it stays, all gone it goes", async () => {
    const r = await planted("rejected", 3);
    await sendBack(r.id, "rejected", 2);
    await offered(r.id, true);
    await sendBack(r.id, "rejected", 1);
    await offered(r.id, false);
  });

  it("held pieces sent back are no longer here, so the button goes", async () => {
    const r = await planted("held", 3);
    await offered(r.id, true);
    await sendBack(r.id, "held", 3);
    await offered(r.id, false);
  });

  it("is not on a draft receipt", async () => {
    await offered((await receiptLike("draft")).id, false);
  });
});
