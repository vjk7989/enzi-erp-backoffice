// S2.3.2 round 1: one post only, claim order, whole pieces, catalogue-checked form, ready-only customs.
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { balances } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { InspectionQueue } from "../../stock/inspection/inspection-queue";
import { ledgerRepo } from "../../stock/ledger/data";
import { SkuDetail } from "../../stock/sku/sku-detail";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo, usePostReceipt } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
beforeEach(() => {
  localStorage.clear();
  search = "";
});

const draft = (qty = 30) =>
  receiptRepo.create({
    number: "GRN-000160", status: "draft", poId: "po-in-000223", locationId: "loc-bhiwandi", receivedOn: "2026-12-10", receivedBy: "x", notes: "",
    lines: [{ poLineId: "po-in-000223-l1", materialId: "mat-gar-drift-jogger", uom: "pcs", qty, qc: "awaiting-inspection", shippedQty: qty, damagedQty: 0, sizes: [{ size: "S", qty: 10 }, { size: "M", qty: qty - 10 }] }],
    history: [],
  });

describe("posting", () => {
  const hook = () => {
    localStorage.setItem(SESSION_KEY, "usr-rajesh");
    return renderHook(() => usePostReceipt(), { wrapper: AppProviders }).result;
  };

  it("two posts at the same moment put the pieces in stock once; the second is refused", async () => {
    const rc = await draft();
    const post = hook();
    let results: PromiseSettledResult<unknown>[] = [];
    await act(async () => {
      results = await Promise.allSettled([post.current.mutateAsync(rc.id), post.current.mutateAsync(rc.id)]);
    });
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toBe("This receipt is already posted.");
    const mine = (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === rc.id);
    expect(mine.reduce((s, m) => s + m.qty, 0)).toBe(30);
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(30);
  });

  it("refuses a garment line with pieces but no sizes, and writes nothing", async () => {
    const rc = await draft();
    await receiptRepo.update(rc.id, { lines: [{ ...rc.lines[0], sizes: undefined }] });
    const before = (await ledgerRepo.list(ALL)).items.length;
    const post = hook();
    await expect(act(() => post.current.mutateAsync(rc.id))).rejects.toThrow("A garment line needs its sizes.");
    expect((await ledgerRepo.list(ALL)).items.length).toBe(before);
  });

  it("refuses a material whose style is not in the catalogue", async () => {
    const rc = await draft();
    await materialRepo.update("mat-gar-drift-jogger", { styleCode: "ghost-style" });
    const before = (await ledgerRepo.list(ALL)).items.length;
    const post = hook();
    await expect(act(() => post.current.mutateAsync(rc.id))).rejects.toThrow(/not in the style catalogue/);
    expect((await receiptRepo.get(rc.id))!.status).toBe("draft");
    expect((await ledgerRepo.list(ALL)).items.length).toBe(before);
  });
});

describe("the receipt form", () => {
  for (const [name, link] of [["unlinked", { styleCode: undefined, colourCode: undefined }], ["unknown style", { styleCode: "ghost-style" }], ["unknown colour", { colourCode: "purple" }]] as const) {
    it(`${name}: no size grid and a clear message`, async () => {
      await materialRepo.update("mat-gar-drift-jogger", link);
      search = "po=po-in-000223";
      renderAs(<ReceiptForm />, "usr-rajesh");
      await screen.findByLabelText("Quantity received, line 1");
      await waitFor(() => expect(screen.getByText(/so its pieces cannot go into stock/)).toBeInTheDocument());
      expect(screen.queryByLabelText(/^Size /)).toBeNull();
    });
  }
});

describe("the carrier claim", () => {
  it("suggests the short and damaged pieces at the order rate", async () => {
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    expect(screen.getByLabelText("Value claimed (INR)")).toHaveValue(285); // 2 short + 1 damaged, at 95
  });

  it("an old claimed receipt shows its text and can still get a claim", async () => {
    await receiptRepo.update("rcp-000018", { claim: "claimed" });
    renderAs(<ReceiptDetail id="rcp-000018" />, "usr-farah");
    expect(await screen.findByText("claimed")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Raise a claim" })).toBeInTheDocument();
  });

  it("there is no claim card when nothing is short or damaged", async () => {
    const rc = await draft();
    await receiptRepo.update(rc.id, { status: "posted" });
    renderAs(<ReceiptDetail id={rc.id} />, "usr-farah");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("heading", { name: "Claim" })).toBeNull();
  });
});

describe("whole pieces and ready-only customs", () => {
  it("the queue will not release 2.5 pieces", async () => {
    const rc = await draft();
    await receiptRepo.update(rc.id, { status: "posted" });
    const { receiptMovements } = await import("@enzi/domain/stock/receipt-stock");
    await ledgerRepo.append(receiptMovements((await receiptRepo.get(rc.id))!, "co-in", (await materialRepo.list(ALL)).items, "x", new Date().toISOString()));
    renderAs(<InspectionQueue />, "usr-meera");
    const table = within(await screen.findByRole("table", { name: /GRN-000160/ }));
    const row = table.getByRole("rowheader", { name: /Charcoal · M$/ }).closest("tr")!;
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: "2.5" } });
    expect(within(row).getByRole("button", { name: /^Pass / })).toBeDisabled();
  });

  it("the SKU page offers customs for ready stock only, and not for 2.5 pieces", async () => {
    const ID = "sku-pace-tee-ember-xs"; // ENZI Singapore: 20 ready at Kavya, 30 on the way at Bhiwandi
    renderAs(<SkuDetail id={ID} />, "usr-sujith");
    const input = await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    expect(screen.getAllByRole("button", { name: "Change owner at customs" })).toHaveLength(1);
    fireEvent.change(input, { target: { value: "2.5" } });
    expect(input.closest("span")!.querySelector("button")).toBeDisabled();
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(input.closest("span")!.querySelector("button")!);
    await waitFor(async () =>
      expect(balances((await ledgerRepo.list(ALL)).items, { skuId: ID, ownerId: "co-in", locationId: "loc-kavya", state: "ready" }).reduce((s, r) => s + r.qty, 0)).toBe(5),
    );
  });
});
