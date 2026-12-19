import { toast } from "@enzi/ui";
import { ReturnNoteSchema, availableQty, returnProblems, returnTotals, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/returns.json";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import receipts from "@/src/data/seed/buying/receipts.json";
import { renderAs } from "../purchase-orders/test-utils";
import { returnRepo } from "./data";
import { ReturnDetail } from "./return-detail";
import { ReturnForm } from "./return-form";
import { ReturnList } from "./return-list";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const JERSEY = "Quantity for Single jersey 180 gsm in Ember";
const REASON = "Why is this being raised?";
const all = async () => (await returnRepo.list({ pageSize: 500 })).items;
const toastsWith = (text: string) => vi.mocked(toast).mock.calls.filter((c) => c[0] === text).length;

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
});

/* ---------------- seed integrity ---------------- */

describe("seed integrity", () => {
  const notes: ReturnNote[] = seed.map((s) => ReturnNoteSchema.parse({ ...s, ...stamp }));
  const prefix = { "debit-note": "DN-", "credit-note-request": "CNR-", "goods-return": "GRT-" } as const;

  it("every number carries its type's prefix and currency/fx/supplier match the order", () => {
    for (const n of notes) {
      expect(n.number.startsWith(prefix[n.type]), n.number).toBe(true);
      const po = pos.find((p) => p.id === n.poId)!;
      expect(n.currency, n.number).toBe(po.currency);
      expect(n.fxRate, n.number).toBe(po.fxRate);
      expect(n.supplierId, n.number).toBe(po.supplierId);
    }
  });

  it("every receipt a note points at exists and belongs to the same order", () => {
    for (const n of notes.filter((x) => x.receiptId)) {
      const r = receipts.find((x) => x.id === n.receiptId);
      expect(r, n.number).toBeDefined();
      expect(r!.poId, n.number).toBe(n.poId);
    }
  });

  it("DN + CNR together never exceed the shortfall of any order line (combined rule)", () => {
    for (const po of pos) {
      for (const l of po.lines) {
        const claimed = notes
          .filter((n) => n.type !== "goods-return")
          .flatMap((n) => n.lines)
          .filter((x) => x.poLineId === l.id)
          .reduce((s, x) => s + x.qty, 0);
        expect(claimed, l.id).toBeLessThanOrEqual(Math.max(0, l.qty - l.receivedQty));
      }
    }
  });

  it("goods returns never exceed what was received on the line, nor their own receipt", () => {
    for (const po of pos) {
      for (const l of po.lines) {
        const returned = notes
          .filter((n) => n.type === "goods-return")
          .flatMap((n) => n.lines)
          .filter((x) => x.poLineId === l.id)
          .reduce((s, x) => s + x.qty, 0);
        expect(returned, l.id).toBeLessThanOrEqual(l.receivedQty);
      }
    }
    for (const n of notes.filter((x) => x.type === "goods-return")) {
      const r = receipts.find((x) => x.id === n.receiptId) as never;
      const po = pos.find((p) => p.id === n.poId)! as never;
      expect(returnProblems(n, po, r, notes), n.number).toEqual([]);
    }
  });

  it("no seeded note claims against a cancelled or draft order", () => {
    for (const n of notes) {
      const po = pos.find((p) => p.id === n.poId)!;
      expect(["cancelled", "draft"], n.number).not.toContain(po.status);
    }
  });

  it("seeded rate and tax match the order line", () => {
    for (const n of notes) {
      const po = pos.find((p) => p.id === n.poId)!;
      for (const l of n.lines) {
        const pl = po.lines.find((x) => x.id === l.poLineId)!;
        expect([l.rate, l.taxPct, l.uom], n.number).toEqual([pl.rate, pl.taxPct, pl.uom]);
      }
    }
  });

  it("the EUR note DN-000002 is €6,510 = ₹5,88,504", () => {
    const n = notes.find((x) => x.number === "DN-000002")!;
    expect(returnTotals(n)).toMatchObject({ total: 6510, totalInr: 588504 });
  });

  it("DN-000001 claims all 600 m of the PO-IN-000208 shortfall, so the combined rule leaves no DN or CNR room there", () => {
    const po = pos.find((p) => p.id === "po-in-000208")!;
    const l = po.lines.find((x) => x.id === "po-in-000208-l1")!;
    const dn = notes.find((n) => n.number === "DN-000001")!;
    expect(dn.poId).toBe("po-in-000208");
    expect(dn.receiptId).toBe("rcp-000009");
    expect(dn.lines.filter((x) => x.poLineId === l.id).reduce((s, x) => s + x.qty, 0)).toBe(l.qty - l.receivedQty); // 600
    expect(availableQty("debit-note", l, undefined, notes)).toBe(0);
    expect(availableQty("credit-note-request", l, undefined, notes)).toBe(0);
  });

  it("PO-IN-000212 has no note and its full 120 m shortfall is available to a DN or a CNR", () => {
    const po = pos.find((p) => p.id === "po-in-000212")!;
    expect(notes.filter((n) => n.poId === "po-in-000212")).toEqual([]);
    expect(availableQty("credit-note-request", po.lines[0], undefined, notes)).toBe(120);
    expect(availableQty("debit-note", po.lines[0], undefined, notes)).toBe(120);
  });
});

/* ---------------- form ---------------- */

describe("ReturnForm prefill", () => {
  it("AC: ?po=212&kind=short prefills 120 m at ₹312 + 5% = ₹39,312 when nothing has claimed the shortfall", async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText(JERSEY)).toHaveValue("120");
    expect(screen.getByText("₹39,312")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("New credit note request for PO-IN-000212");
  });

  it("combined rule: with DN-000001 already covering the 600 m PO-IN-000208 shortfall, a CNR cannot be raised", async () => {
    search = "po=po-in-000208&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText(/Nothing is short on this order, or it is already covered/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise credit note request" })).toBeDisabled();
  });

  it("with the seed as is, ?po=po-in-000212&kind=short opens at 120 m = ₹39,312", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText(JERSEY)).toHaveValue("120");
    expect(screen.getByText("₹39,312")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise credit note request" })).toBeEnabled();
  });

  it("AC: &invoice=<id> is stored on the note", async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212&kind=short&invoice=ST-2291";
    renderAs(<ReturnForm />);
    await screen.findByLabelText(JERSEY);
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: "120 m short." } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await all()).find((n) => n.poId === "po-in-000212" && n.type === "credit-note-request");
    expect(made?.invoiceId).toBe("ST-2291");
  });

  it("no &invoice leaves invoiceId unset (not an empty string)", async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    await screen.findByLabelText(JERSEY);
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: "Short." } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await all()).find((n) => n.poId === "po-in-000212" && n.type === "credit-note-request");
    expect(made?.invoiceId).toBeUndefined();
  });

  it("AC: ?receipt= prefills received minus already returned (600 - 40 on PO-IN-000206) and saves a GRT number", async () => {
    search = "receipt=rcp-000007";
    renderAs(<ReturnForm />);
    // Wait until the existing notes have loaded (the limit line says 560), then the input must match it.
    expect(await screen.findByText(/Up to 560 m/)).toBeInTheDocument();
    const qty = screen.getByLabelText(/^Quantity for /);
    expect(qty).toHaveValue("560");
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: "More bad weave." } });
    fireEvent.click(screen.getByRole("button", { name: "Raise goods return" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("GRT-000003 is raised."));
    const made = (await all()).find((n) => n.number === "GRT-000003");
    expect(made).toMatchObject({ type: "goods-return", receiptId: "rcp-000007", poId: "po-in-000206", status: "raised" });
    expect(made?.lines[0].qty).toBe(560);
  });

  it("a fully returned receipt says nothing is left to send back", async () => {
    await returnRepo.update("ret-grt-2", { lines: [{ ...seed[5].lines[0], qty: 800 }] as never });
    search = "receipt=rcp-000008";
    renderAs(<ReturnForm />);
    expect(await screen.findByText("No goods are left to send back on this order.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise goods return" })).toBeDisabled();
  });

  it("an unknown receipt id says so", async () => {
    search = "receipt=rcp-nope";
    renderAs(<ReturnForm />);
    expect(await screen.findByText("We can't find that receipt.")).toBeInTheDocument();
  });

  it("no params asks which order", async () => {
    renderAs(<ReturnForm />);
    expect(await screen.findByText("Which order is this about?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Raise/ })).not.toBeInTheDocument();
  });
});

describe("ReturnForm limits and refusals", () => {
  const open212 = async () => {
    await returnRepo.remove("ret-dn-1");
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    return screen.findByLabelText(JERSEY);
  };
  const submitWith = (qtyEl: HTMLElement, qty: string, reason = "Short.") => {
    fireEvent.change(qtyEl, { target: { value: qty } });
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: reason } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
  };

  it.each(["0", "-5", "abc", ""])("qty %j saves nothing", async (v) => {
    const before = (await all()).length;
    submitWith(await open212(), v);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await all()).length).toBe(before - 1); // only the removed DN is gone
  });

  it("qty just above the shortfall (120.01) is refused", async () => {
    submitWith(await open212(), "120.01");
    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 120 m can be claimed, not 120.01/);
    expect(push).not.toHaveBeenCalled();
  });

  it("the smallest qty (0.01) is accepted", async () => {
    submitWith(await open212(), "0.01");
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("a whitespace-only reason is refused", async () => {
    submitWith(await open212(), "120", "   \n\t ");
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("double-clicking raise creates only one note", async () => {
    const qty = await open212();
    fireEvent.change(qty, { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: "Short." } });
    const btn = screen.getByRole("button", { name: "Raise credit note request" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(push).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect((await all()).filter((n) => n.poId === "po-in-000212" && n.type === "credit-note-request")).toHaveLength(1);
  });

  it("a PO with no shortfall (PO-IN-000204, all 1,500 m in) shows a sentence and cannot save", async () => {
    search = "po=po-in-000204&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText(/Nothing is short on this order, or it is already covered/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise credit note request" })).toBeDisabled();
    expect(screen.queryByLabelText(/^Quantity for /)).not.toBeInTheDocument();
  });

  it("a cancelled PO (PO-IN-000221) offers nothing to claim and cannot save", async () => {
    search = "po=po-in-000221&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText(/Nothing is short on this order, or it is already covered/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Raise credit note request" })).toBeDisabled();
  });

  it("an unknown PO id says so", async () => {
    search = "po=po-nope&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
  });

  it("EUR PO-SG-000001: 200 kg short at €31 + 5% shows EUR 6,510 and ₹5,88,504, saved at the PO's fx", async () => {
    await returnRepo.remove("ret-dn-2");
    search = "po=po-sg-000001&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByLabelText(/^Quantity for /)).toHaveValue("200");
    expect(screen.getByText(/EUR 6,510/)).toBeInTheDocument();
    expect(screen.getByText(/₹5,88,504/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(REASON), { target: { value: "Missing." } });
    fireEvent.click(screen.getByRole("button", { name: "Raise credit note request" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await all()).find((n) => n.poId === "po-sg-000001" && n.type === "credit-note-request");
    expect(made).toMatchObject({ currency: "EUR", fxRate: 90.4 });
  });

  it("combined rule on EUR: DN-000002 already claims the 200 kg, so a CNR is refused", async () => {
    search = "po=po-sg-000001&kind=short";
    renderAs(<ReturnForm />);
    expect(await screen.findByText(/Nothing is short on this order, or it is already covered/)).toBeInTheDocument();
  });
});

describe("ReturnForm roles", () => {
  it.each([
    ["usr-rajesh", "warehouse"],
    ["usr-farah", "finance"],
    ["usr-aditi", "sourcing"],
  ])("%s (%s) can raise", async (userId) => {
    search = "receipt=rcp-000007";
    renderAs(<ReturnForm />, userId);
    expect(await screen.findByRole("button", { name: "Raise goods return" })).toBeEnabled();
  });
  it.each(["usr-meera", "usr-kabir"])("%s cannot raise", async (userId) => {
    search = "receipt=rcp-000007";
    renderAs(<ReturnForm />, userId);
    expect(await screen.findByText(/Only sourcing, finance, the warehouse or the founder/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Raise/ })).not.toBeInTheDocument();
  });
});

/* ---------------- detail ---------------- */

describe("ReturnDetail", () => {
  it("EUR DN-000002 shows the amount in EUR and in ₹", async () => {
    renderAs(<ReturnDetail id="ret-dn-2" />);
    expect((await screen.findAllByText(/EUR 6,510/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/₹5,88,504/).length).toBeGreaterThan(0);
  });

  it("DetailPanel links the supplier, order and receipt and shows the invoice; history is listed", async () => {
    renderAs(<ReturnDetail id="ret-dn-1" />);
    expect(await screen.findByRole("link", { name: "Shree Textiles Surat" })).toHaveAttribute("href", "/buying/suppliers/view?id=sup-shree");
    expect(await screen.findByRole("link", { name: "PO-IN-000208" })).toHaveAttribute("href", "/buying/purchase-orders/view?id=po-in-000208");
    expect(screen.getByRole("link", { name: "Open the receipt" })).toHaveAttribute("href", "/buying/receipts/view?id=rcp-000009");
    expect(screen.queryByText("Invoice")).not.toBeInTheDocument();
    expect(screen.getByText("Aditi Rao raised debit note DN-000001.")).toBeInTheDocument();
  });

  it("double-clicking acknowledge records it once", async () => {
    renderAs(<ReturnDetail id="ret-dn-1" />);
    const btn = await screen.findByRole("button", { name: "Supplier acknowledged it" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("DN-000001 is acknowledged by the supplier."));
    await screen.findByText("Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits)."); // FQ10/R4: an acknowledged DN shows the R4 text, not "Mark as settled"
    await new Promise((r) => setTimeout(r, 50));
    expect(toastsWith("DN-000001 is acknowledged by the supplier.")).toBe(1);
    const saved = await returnRepo.get("ret-dn-1");
    expect(saved?.status).toBe("acknowledged");
    expect(saved?.history).toHaveLength(2);
  });

  it("double-confirming settle records it once", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as settled" }));
    const confirm = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Mark as settled" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("GRT-000001 is settled."));
    await new Promise((r) => setTimeout(r, 50));
    expect(toastsWith("GRT-000001 is settled.")).toBe(1);
    expect((await returnRepo.get("ret-grt-1"))?.history).toHaveLength(3);
  });

  it("re-opening settle before the first save lands does not settle twice", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as settled" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Mark as settled" }));
    const again = screen.queryByRole("button", { name: "Mark as settled" });
    if (again) {
      fireEvent.click(again);
      const dlg = screen.queryByRole("alertdialog");
      if (dlg) fireEvent.click(within(dlg).getByRole("button", { name: "Mark as settled" }));
    }
    await waitFor(() => expect(toast).toHaveBeenCalledWith("GRT-000001 is settled."));
    await new Promise((r) => setTimeout(r, 50));
    expect(toastsWith("GRT-000001 is settled.")).toBe(1);
  });

  it("cancelling the settle confirmation changes nothing", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as settled" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep it" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(toast).not.toHaveBeenCalled();
    expect((await returnRepo.get("ret-grt-1"))?.status).toBe("acknowledged");
  });

  it("settling shows the ₹ value in the confirmation", async () => {
    renderAs(<ReturnDetail id="ret-grt-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as settled" }));
    expect(within(await screen.findByRole("alertdialog")).getByText(/₹17,640/)).toBeInTheDocument(); // 40 × 420 + 5%
  });

  it.each(["usr-rajesh", "usr-meera", "usr-kabir"])("%s sees no acknowledge or settle actions", async (userId) => {
    const { unmount } = renderAs(<ReturnDetail id="ret-dn-1" />, userId);
    await screen.findByText("DN-000001");
    expect(screen.queryByRole("button", { name: "Supplier acknowledged it" })).not.toBeInTheDocument();
    unmount();
    renderAs(<ReturnDetail id="ret-grt-1" />, userId);
    await screen.findByText("GRT-000001");
    expect(screen.queryByRole("button", { name: "Mark as settled" })).not.toBeInTheDocument();
  });

  it("finance sees both actions", async () => {
    const { unmount } = renderAs(<ReturnDetail id="ret-dn-1" />, "usr-farah");
    expect(await screen.findByRole("button", { name: "Supplier acknowledged it" })).toBeInTheDocument();
    unmount();
    renderAs(<ReturnDetail id="ret-grt-1" />, "usr-farah");
    expect(await screen.findByRole("button", { name: "Mark as settled" })).toBeInTheDocument();
  });

  it.each(["", "ret-xx", "../ret-dn-1"])("unknown id %j shows the not-found state", async (id) => {
    renderAs(<ReturnDetail id={id} />);
    expect(await screen.findByText("We could not find this note.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to returns and notes" })).toHaveAttribute("href", "/buying/returns");
  });
});

/* ---------------- list ---------------- */

describe("ReturnList", () => {
  it("type and status chips combine: CNR + Acknowledged is CNR-000001 only", async () => {
    renderAs(<ReturnList />);
    await screen.findByRole("link", { name: "DN-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Credit note requests" }));
    fireEvent.click(screen.getByRole("radio", { name: "Acknowledged" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "CNR-000002" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "CNR-000001" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "DN-000001" })).not.toBeInTheDocument();
  });

  it("a chip combination with no match shows the empty sentence", async () => {
    renderAs(<ReturnList />);
    await screen.findByRole("link", { name: "DN-000001" });
    fireEvent.click(screen.getByRole("radio", { name: "Debit notes" }));
    fireEvent.click(screen.getByRole("radio", { name: "Settled" }));
    expect(await screen.findByText("No return or note matches these filters.")).toBeInTheDocument();
  });

  it("search finds a note by number and by supplier", async () => {
    renderAs(<ReturnList />);
    await screen.findByRole("link", { name: "DN-000001" });
    const box = screen.getByRole("searchbox", { name: "Search the table" });
    fireEvent.change(box, { target: { value: "DN-000002" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "DN-000001" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "DN-000002" })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "PackCraft" } });
    await waitFor(() => expect(screen.getByRole("link", { name: "CNR-000001" })).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "DN-000002" })).not.toBeInTheDocument();
  });

  it("EUR note is listed at its ₹ value", async () => {
    renderAs(<ReturnList />);
    expect(await screen.findByText("₹5,88,504")).toBeInTheDocument();
  });

  it("warehouse sees the new button, QC does not", async () => {
    const { unmount } = renderAs(<ReturnList />, "usr-rajesh");
    expect(await screen.findByRole("link", { name: "New return or note" })).toBeInTheDocument();
    unmount();
    renderAs(<ReturnList />, "usr-meera");
    await screen.findByRole("link", { name: "DN-000001" });
    expect(screen.queryByRole("link", { name: "New return or note" })).not.toBeInTheDocument();
  });

  it("with every note settled it says nothing is waiting", async () => {
    for (const s of seed) await returnRepo.update(s.id, { status: "settled" });
    renderAs(<ReturnList />);
    expect(await screen.findByText("Nothing is waiting on a supplier.")).toBeInTheDocument();
  });
});

/* ---------------- suggested reason ---------------- */

describe("edge: suggested reason", () => {
  const EMBER = "Single jersey 180 gsm in Ember";
  const BONE = "Single jersey 180 gsm in Bone";
  const raise = () => screen.getByRole("button", { name: /^Raise / });

  /** Seeds a partly received order with two short lines: Ember 120 m short, Bone 50 m short. */
  const twoShortLines = () => {
    const base = pos.find((p) => p.id === "po-in-000212")!;
    const l1 = base.lines[0];
    const extra = {
      ...base,
      id: "po-in-999001",
      number: "PO-IN-999001",
      lines: [
        { ...l1, id: "po-in-999001-l1", qty: 1200, receivedQty: 1080, invoicedQty: 0 },
        { ...l1, id: "po-in-999001-l2", materialId: "mat-jer-bone", qty: 500, receivedQty: 450, invoicedQty: 0 },
      ],
    };
    localStorage.setItem("enzi:v2:purchase-orders", JSON.stringify([...pos, extra].map((p) => ({ ...p, ...stamp }))));
    search = "po=po-in-999001&kind=short";
  };

  it("follows quantity edits until the user types", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-000212.`));
    fireEvent.change(screen.getByLabelText(JERSEY), { target: { value: "75" } });
    expect(reason).toHaveValue(`75 m of ${EMBER} did not arrive on PO-IN-000212.`);
    fireEvent.change(screen.getByLabelText(JERSEY), { target: { value: "12.5" } });
    expect(reason).toHaveValue(`12.5 m of ${EMBER} did not arrive on PO-IN-000212.`);
    fireEvent.change(reason, { target: { value: "Supplier confirmed the rest is lost." } });
    fireEvent.change(screen.getByLabelText(JERSEY), { target: { value: "100" } });
    expect(reason).toHaveValue("Supplier confirmed the rest is lost.");
  });

  it("typing the suggestion word for word still stops it following", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-000212.`));
    fireEvent.change(reason, { target: { value: `120 m of ${EMBER} did not arrive on PO-IN-000212. ` } });
    fireEvent.change(screen.getByLabelText(JERSEY), { target: { value: "60" } });
    expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-000212. `);
  });

  it("a multi-line shortfall gives one sentence per line, in PO line order", async () => {
    twoShortLines();
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() =>
      expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-999001. 50 m of ${BONE} did not arrive on PO-IN-999001.`),
    );
  });

  it("editing one line changes only that line's sentence; a zero line drops its sentence", async () => {
    twoShortLines();
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await screen.findByLabelText(`Quantity for ${BONE}`);
    fireEvent.change(screen.getByLabelText(`Quantity for ${BONE}`), { target: { value: "20" } });
    expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-999001. 20 m of ${BONE} did not arrive on PO-IN-999001.`);
    fireEvent.change(screen.getByLabelText(`Quantity for ${EMBER}`), { target: { value: "0" } });
    expect(reason).toHaveValue(`20 m of ${BONE} did not arrive on PO-IN-999001.`);
  });

  it("clearing the suggestion shows the required error and saves nothing", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).not.toHaveValue(""));
    const before = (await all()).length;
    fireEvent.change(reason, { target: { value: "" } });
    fireEvent.click(raise());
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await all()).length).toBe(before);
  });

  it("a cleared reason does not come back when quantities change", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).not.toHaveValue(""));
    fireEvent.change(reason, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(JERSEY), { target: { value: "90" } });
    expect(reason).toHaveValue("");
  });

  it("a whitespace-only reason is refused as missing", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).not.toHaveValue(""));
    fireEvent.change(reason, { target: { value: "   \n " } });
    fireEvent.click(raise());
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("the receipt suggestion is editable and clearing it shows the required error", async () => {
    search = "receipt=rcp-000001";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    expect(reason).toHaveValue("Returning goods received on GRN-000001.");
    fireEvent.change(reason, { target: { value: "Torn rolls." } });
    expect(reason).toHaveValue("Torn rolls.");
    fireEvent.change(reason, { target: { value: "" } });
    fireEvent.click(raise());
    expect(await screen.findByText("Say why")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("an accepted suggestion is saved as the note's reason", async () => {
    search = "po=po-in-000212&kind=short";
    renderAs(<ReturnForm />);
    const reason = await screen.findByLabelText(REASON);
    await waitFor(() => expect(reason).toHaveValue(`120 m of ${EMBER} did not arrive on PO-IN-000212.`));
    fireEvent.click(raise());
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await all()).find((n) => n.poId === "po-in-000212");
    expect(saved?.reason).toBe(`120 m of ${EMBER} did not arrive on PO-IN-000212.`);
  });
});
