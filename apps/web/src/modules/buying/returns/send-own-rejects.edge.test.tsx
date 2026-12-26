// E32.8 edges: the send dialog offers the receipt's own rejects first. The filling rule is tested in return-own-rejects.edge.test.ts.
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo } from "../receipts/data";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const L = "sku-flex-jogger-charcoal-l";
const XS = "sku-flex-jogger-charcoal-xs";
const rejected = (skuId: string, qty: number, refId: string): NewMovement => ({
  at: "2026-12-20T09:00:00.000Z", by: "Meera", skuId, locationId: "loc-bhiwandi", ownerId: "co-in", state: "rejected", kind: "opening", refType: "receipt", refId, qty,
});

/** A raised return of the 3 XS rejected from its receipt, while 4 L from another receipt lie rejected at the same place. */
const plant = async () => {
  const { id: _, createdAt: _c, updatedAt: _u, ...like } = (await receiptRepo.get("rcp-000018"))!;
  const lines = [{ poLineId: "po-in-000225-l1", materialId: "mat-gar-drift-jogger", uom: "pcs" as const, qty: 10, qc: "rejected" as const, sizes: [{ size: "XS" as const, qty: 10 }] }];
  const receipt = await receiptRepo.create({ ...like, number: "GRN-009001", lines });
  await ledgerRepo.append([rejected(L, 4, "rcp-other"), rejected(XS, 3, receipt.id)]);
  const { id: _i, createdAt: _d, updatedAt: _v, ...grt } = (await returnRepo.get("ret-grt-1"))!;
  return returnRepo.create({
    ...grt, number: "GRT-009001", status: "raised", poId: receipt.poId, receiptId: receipt.id,
    lines: [{ poLineId: "po-in-000225-l1", materialId: "mat-gar-drift-jogger", description: "Joggers", qty: 3, uom: "pcs", rate: 100, taxPct: 5 }],
  });
};
const open = async (id: string) => {
  renderAs(<ReturnDetail id={id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Mark as sent" }));
  const d = within(await screen.findByRole("dialog"));
  await d.findByText("3 of 3 raised");
  return d;
};
const box = (d: Awaited<ReturnType<typeof open>>, size: string) => d.getByRole("textbox", { name: new RegExp(` ${size} Rejected$`) });
const left = async (id: string) => (await ledgerRepo.list({ pageSize: 1_000_000 })).items.filter((m) => m.kind === "supplier-return" && m.refId === id).map((m) => [m.skuId, m.state, m.qty]);
const sent = (id: string) => waitFor(async () => expect((await returnRepo.get(id))!.status).toBe("sent"));

beforeEach(() => localStorage.clear());

describe("edge: sending a receipt's rejects (E32.8)", () => {
  it("sent without touching a quantity, the size rejected from the receipt leaves, not the one listed first", async () => {
    const { id } = await plant();
    const d = await open(id);
    expect([box(d, "L"), box(d, "XS")].map((b) => (b as HTMLInputElement).value)).toEqual(["0", "3"]);
    fireEvent.click(d.getByRole("button", { name: "Send" }));
    await sent(id);
    expect(await left(id)).toEqual([[XS, "rejected", -3]]);
  });

  it("every quantity can still be changed, and what was typed is what leaves", async () => {
    const { id } = await plant();
    const d = await open(id);
    fireEvent.change(box(d, "L"), { target: { value: "2" } });
    fireEvent.change(box(d, "XS"), { target: { value: "1" } });
    fireEvent.click(d.getByRole("button", { name: "Send" }));
    await sent(id);
    expect(await left(id)).toEqual([[L, "rejected", -2], [XS, "rejected", -1]]);
  });
});
