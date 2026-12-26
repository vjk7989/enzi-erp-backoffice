// S2.3.2: garment receipts write the ledger, QC drives it from both the receipt and the inspection queue, customs owner change.
import { ValidationError } from "@enzi/domain";
import { balances } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { InspectionQueue } from "../../stock/inspection/inspection-queue";
import { giveReason } from "../../stock/inspection/test-utils";
import { ledgerRepo } from "../../stock/ledger/data";
import { SkuDetail } from "../../stock/sku/sku-detail";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { materialRepo } from "../materials/data";
import { receiptRepo } from "./data";
import { ReceiptDetail } from "./receipt-detail";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const QC = "usr-meera";
const WAREHOUSE = "usr-rajesh";
const FINANCE = "usr-farah";
const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

beforeEach(() => {
  localStorage.clear();
  search = "";
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
});

const draft = (n: number, over: { qty?: number; sizes?: { size: "S" | "M"; qty: number }[]; shippedQty?: number; damagedQty?: number } = {}) =>
  receiptRepo.create({
    number: `GRN-0001${n}`,
    status: "draft",
    poId: "po-in-000223",
    locationId: "loc-bhiwandi",
    receivedOn: "2026-12-10",
    receivedBy: "x",
    notes: "",
    lines: [
      {
        poLineId: "po-in-000223-l1",
        materialId: "mat-gar-drift-jogger",
        uom: "pcs",
        qty: over.qty ?? 30,
        qc: "awaiting-inspection",
        shippedQty: over.shippedQty ?? 30,
        damagedQty: over.damagedQty ?? 0,
        sizes: over.sizes ?? [{ size: "S", qty: 10 }, { size: "M", qty: 20 }],
      },
    ],
    history: [],
  });

const stock = async (receiptId: string) => {
  const items = (await ledgerRepo.list(ALL)).items.filter((m) => m.refType === "receipt" && m.refId === receiptId);
  return balances(items).map((r) => `${r.skuId.split("-").pop()}:${r.state}:${r.ownerId}:${r.qty}`).sort();
};

const post = async (id: string, as = FOUNDER) => {
  renderAs(<ReceiptDetail id={id} />, as);
  fireEvent.click(await screen.findByRole("button", { name: "Post this receipt" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Post this receipt" }));
};

describe("posting a garment receipt", () => {
  it("writes one awaiting-inspection receipt movement per SKU, owner = the PO company, and the order receives the good pieces", async () => {
    const rc = await draft(1);
    await post(rc.id, FOUNDER);
    await waitFor(async () => expect((await receiptRepo.get(rc.id))!.status).toBe("posted"));
    expect(await stock(rc.id)).toEqual(["m:awaiting-inspection:co-in:20", "s:awaiting-inspection:co-in:10"]);
    const moves = (await ledgerRepo.list(ALL)).items.filter((m) => m.refId === rc.id);
    expect(moves.every((m) => m.kind === "receipt" && m.locationId === "loc-bhiwandi" && m.skuId.startsWith("sku-flex-jogger-charcoal-"))).toBe(true);
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(30);
  });

  it("leaves the receipt a draft, and the order and ledger untouched, when the ledger refuses the batch", async () => {
    const rc = await draft(2);
    const before = (await ledgerRepo.list(ALL)).items.length;
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["The ledger said no."] }));
    await post(rc.id);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The ledger said no."));
    expect((await receiptRepo.get(rc.id))!.status).toBe("draft");
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(0);
    expect((await ledgerRepo.list(ALL)).items.length).toBe(before);
  });

  // S5.4 / ADR-047: fabric now enters the ledger as ready stock under the material id; no garment SKU rows.
  it("writes a ready movement for the material and no garment SKU rows for a receipt of fabric", async () => {
    const fabric = (await receiptRepo.list(ALL)).items.find((r) => r.status === "draft" && r.lines[0].materialId.startsWith("mat-") && !r.lines[0].sizes)!;
    await post(fabric.id, FOUNDER);
    await waitFor(async () => expect((await receiptRepo.get(fabric.id))!.status).toBe("posted"));
    const moves = (await ledgerRepo.list(ALL)).items.filter((m) => m.refType === "receipt" && m.refId === fabric.id);
    const goodLines = fabric.lines.filter((l) => l.qty > 0);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.kind === "receipt" && m.state === "ready" && m.qty > 0 && m.skuId.startsWith("mat-"))).toBe(true);
    expect(moves.some((m) => m.skuId.startsWith("sku-"))).toBe(false);
    expect(new Set(moves.map((m) => m.skuId))).toEqual(new Set(goodLines.map((l) => l.materialId)));
    expect(moves.reduce((s, m) => s + m.qty, 0)).toBeCloseTo(goodLines.reduce((s, l) => s + l.qty, 0), 3);
    expect(screen.queryByRole("button", { name: /^Pass / })).not.toBeInTheDocument();
  });
});

describe("QC from the Buying receipt", () => {
  const posted = async (n: number) => {
    const rc = await draft(n);
    await post(rc.id);
    await waitFor(async () => expect((await receiptRepo.get(rc.id))!.status).toBe("posted"));
    return rc;
  };
  const qcOf = async (id: string) => (await receiptRepo.get(id))!.lines[0].qc;

  it("pass moves every piece to ready and the line shows passed", async () => {
    const rc = await posted(3);
    fireEvent.click(await screen.findByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await qcOf(rc.id)).toBe("passed"));
    expect(await stock(rc.id)).toEqual(["m:ready:co-in:20", "s:ready:co-in:10"]);
  });

  it("hold, then held to ready, then the ledger and the line agree at each step", async () => {
    const rc = await posted(4);
    fireEvent.click(await screen.findByRole("button", { name: /^Hold / }));
    await giveReason();
    await waitFor(async () => expect(await qcOf(rc.id)).toBe("held"));
    expect(await stock(rc.id)).toEqual(["m:held:co-in:20", "s:held:co-in:10"]);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Hold / })).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await qcOf(rc.id)).toBe("passed"));
    expect(await stock(rc.id)).toEqual(["m:ready:co-in:20", "s:ready:co-in:10"]);
  });

  it("reject moves the pieces to rejected", async () => {
    const rc = await posted(5);
    fireEvent.click(await screen.findByRole("button", { name: /^Reject / }));
    await giveReason();
    await waitFor(async () => expect(await qcOf(rc.id)).toBe("rejected"));
    expect(await stock(rc.id)).toEqual(["m:rejected:co-in:20", "s:rejected:co-in:10"]);
  });

  it("warehouse can post but sees no inspection buttons", async () => {
    const rc = await draft(6);
    await post(rc.id, WAREHOUSE);
    await waitFor(async () => expect((await receiptRepo.get(rc.id))!.status).toBe("posted"));
    expect(screen.queryByRole("button", { name: /^Pass / })).not.toBeInTheDocument();
  });
});

describe("Stock inspection queue", () => {
  /** A posted garment receipt with its stock in the ledger, as posting writes it: S 10, M 30, L 20, XL 40, all awaiting inspection. */
  const posted = async () => {
    const sizes = [{ size: "S" as const, qty: 10 }, { size: "M" as const, qty: 30 }, { size: "L" as const, qty: 20 }, { size: "XL" as const, qty: 40 }];
    const rc = await receiptRepo.create({
      number: "GRN-000150", status: "posted", poId: "po-in-000223", locationId: "loc-bhiwandi", receivedOn: "2026-12-10", receivedBy: "x", notes: "",
      lines: [{ poLineId: "po-in-000223-l1", materialId: "mat-gar-drift-jogger", uom: "pcs", qty: 100, qc: "awaiting-inspection", shippedQty: 100, damagedQty: 0, sizes }],
      history: [],
    });
    await ledgerRepo.append(receiptMovements(rc, "co-in", (await materialRepo.list(ALL)).items, "Rajesh", new Date().toISOString()));
    return rc;
  };
  const mine = async () => within(await screen.findByRole("table", { name: /GRN-000150/ }));
  const rowOf = async (text: RegExp) => (await (await mine()).findByRole("rowheader", { name: text })).closest("tr")!;
  const qcOf = async (id: string) => (await receiptRepo.get(id))!.lines[0].qc;

  it("lists awaiting stock grouped by receipt and SKU, from the ledger", async () => {
    await posted();
    renderAs(<InspectionQueue />, QC);
    expect(await screen.findByRole("link", { name: "GRN-000150" })).toBeInTheDocument();
    expect(await (await mine()).findAllByText("Awaiting inspection")).toHaveLength(4);
    expect((await mine()).getByRole("rowheader", { name: /Flex Jogger · Charcoal · XL/ })).toBeInTheDocument();
  });

  it("releases part of a row; the receipt line stays awaiting and its page shows the mix", async () => {
    const rc = await posted();
    renderAs(<InspectionQueue />, QC);
    const row = await rowOf(/Charcoal · M$/);
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: "10" } });
    fireEvent.click(within(row).getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await stock(rc.id)).toContain("m:ready:co-in:10"));
    expect(await stock(rc.id)).toContain("m:awaiting-inspection:co-in:20");
    expect(await qcOf(rc.id)).toBe("awaiting-inspection");
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    expect(await screen.findByText(/10 ready/)).toBeInTheDocument();
  });

  it("will not release more pieces than are waiting", async () => {
    await posted();
    renderAs(<InspectionQueue />, QC);
    const row = await rowOf(/Charcoal · M$/);
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: "31" } });
    expect(within(row).getByRole("button", { name: /^Pass / })).toBeDisabled();
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: "0" } });
    expect(within(row).getByRole("button", { name: /^Pass / })).toBeDisabled();
  });

  it("holds a row, then takes the held pieces to ready (a held row has no hold button)", async () => {
    const rc = await posted();
    renderAs(<InspectionQueue />, QC);
    fireEvent.click(within(await rowOf(/Charcoal · XL$/)).getByRole("button", { name: /^Hold / }));
    await giveReason();
    await waitFor(async () => expect(await stock(rc.id)).toContain("xl:held:co-in:40"));
    const row = await waitFor(async () => {
      const r = await rowOf(/Charcoal · XL$/);
      expect(within(r).getByText("Held")).toBeInTheDocument();
      return r;
    });
    expect(within(row).queryByRole("button", { name: /^Hold / })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await stock(rc.id)).toContain("xl:ready:co-in:40"));
  });

  it("once nothing waits the line shows held while a SKU is held, and the history records the inspection", async () => {
    const rc = await posted();
    renderAs(<InspectionQueue />, QC);
    fireEvent.click(within(await rowOf(/Charcoal · XL$/)).getByRole("button", { name: /^Hold / }));
    await giveReason();
    await waitFor(async () => expect(await stock(rc.id)).toContain("xl:held:co-in:40"));
    for (const size of ["S", "M", "L"]) {
      fireEvent.click(within(await rowOf(new RegExp(`Charcoal · ${size}$`))).getByRole("button", { name: /^Pass / }));
      await waitFor(() => expect(within(screen.getByRole("table", { name: /GRN-000150/ })).queryByRole("rowheader", { name: new RegExp(`Charcoal · ${size}$`) })).not.toBeInTheDocument());
    }
    expect(await qcOf(rc.id)).toBe("held");
    expect((await receiptRepo.get(rc.id))!.history[0].text).toMatch(/^Inspection · 20 to ready/);
  });

  it("is read-only for warehouse and finance", async () => {
    await posted();
    for (const user of [WAREHOUSE, FINANCE]) {
      const view = renderAs(<InspectionQueue />, user);
      await screen.findByRole("link", { name: "GRN-000150" });
      expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) / })).not.toBeInTheDocument();
      expect(screen.getAllByText("View only").length).toBeGreaterThan(0);
      view.unmount();
    }
  });

  it("lists the seeded GRN-000018 with its held SKU and its passed SKUs left out", async () => {
    renderAs(<InspectionQueue />, QC);
    const table = within(await screen.findByRole("table", { name: /GRN-000018/ }));
    expect(within(table.getByRole("rowheader", { name: /Charcoal · XL$/ }).closest("tr")!).getByText("Held")).toBeInTheDocument();
    expect(table.queryByRole("rowheader", { name: /Charcoal · S$/ })).not.toBeInTheDocument();
    expect((await receiptRepo.get("rcp-000018"))!.lines[0].qc).toBe("awaiting-inspection");
  });
});

describe("owner change at customs", () => {
  const ID = "sku-pace-tee-ember-xs";
  const owned = async (owner: string, loc: string, state: string) =>
    balances((await ledgerRepo.list(ALL)).items, { skuId: ID, ownerId: owner, locationId: loc, state: state as never }).reduce((s, r) => s + r.qty, 0);

  it("moves a chosen quantity from ENZI Singapore to ENZI India for the founder", async () => {
    search = `id=${ID}`;
    renderAs(<SkuDetail id={ID} />, FOUNDER);
    const input = await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(input.closest("span")!.querySelector("button")!);
    await waitFor(async () => expect(await owned("co-in", "loc-kavya", "ready")).toBe(5));
    expect(await owned("co-sg", "loc-kavya", "ready")).toBe(15);
  });

  it("finance may; warehouse, qc and the store do not see it", async () => {
    for (const [user, sees] of [[FINANCE, true], [WAREHOUSE, false], [QC, false], ["usr-priya", false]] as const) {
      search = `id=${ID}`;
      localStorage.clear();
      const view = renderAs(<SkuDetail id={ID} />, user);
      await screen.findByText(/Why \d+ and not/);
      expect(screen.queryAllByRole("button", { name: "Change owner at customs" }).length > 0, user).toBe(sees);
      view.unmount();
    }
  });

  it("does not offer more pieces than ENZI Singapore owns", async () => {
    search = `id=${ID}`;
    renderAs(<SkuDetail id={ID} />, FOUNDER);
    const input = await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    fireEvent.change(input, { target: { value: "21" } });
    expect(input.closest("span")!.querySelector("button")).toBeDisabled();
  });
});
