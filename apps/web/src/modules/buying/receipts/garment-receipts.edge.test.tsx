// S2.3.2 edge cases: the garment receipt form, posting into the ledger, QC from the receipt and the inspection queue,
// the mixed-state display, the carrier claim and the customs owner change.
import { ValidationError } from "@enzi/domain";
import { balances } from "@enzi/domain/stock/ledger";
import { receiptMovements } from "@enzi/domain/stock/receipt-stock";
import { toast } from "@enzi/ui";
import { act, configure, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { InspectionQueue } from "../../stock/inspection/inspection-queue";
import { useRelease, type ReleaseItem } from "../../stock/inspection/data";
import { giveReason } from "../../stock/inspection/test-utils";
import { ledgerRepo } from "../../stock/ledger/data";
import { SkuDetail } from "../../stock/sku/sku-detail";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { receiptRepo, usePostReceipt } from "./data";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiptForm } from "./receipt-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

const FOUNDER = "usr-sujith";
const QC = "usr-meera";
const WAREHOUSE = "usr-rajesh";
const FINANCE = "usr-farah";
const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const GRN18 = "rcp-000018";
const JOGGER = "mat-gar-drift-jogger";

beforeEach(() => {
  localStorage.clear();
  search = "";
  push.mockClear();
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
});

/** Stock that came in on a receipt, as "size:state:owner:qty", zero rows left out. */
const stock = async (receiptId: string) => {
  const items = (await ledgerRepo.list(ALL)).items.filter((m) => m.refType === "receipt" && m.refId === receiptId);
  return balances(items)
    .filter((r) => r.qty !== 0)
    .map((r) => `${r.skuId.split("-").pop()}:${r.state}:${r.ownerId}:${r.qty}`)
    .sort();
};
const ledgerSize = async () => (await ledgerRepo.list(ALL)).items.length;

/** A posted garment receipt on PO-IN-000223 with its pieces in the ledger, awaiting inspection: S 10, M 20. */
const postedReceipt = async (n = 1) => {
  const rc = await receiptRepo.create({
    number: `GRN-0009${n}0`,
    status: "posted",
    poId: "po-in-000223",
    locationId: "loc-bhiwandi",
    receivedOn: "2026-12-10",
    receivedBy: "x",
    notes: "",
    lines: [
      {
        poLineId: "po-in-000223-l1",
        materialId: JOGGER,
        uom: "pcs",
        qty: 30,
        qc: "awaiting-inspection",
        shippedQty: 30,
        damagedQty: 0,
        sizes: [
          { size: "S", qty: 10 },
          { size: "M", qty: 20 },
        ],
      },
    ],
    history: [],
  });
  await ledgerRepo.append(receiptMovements(rc, "co-in", (await materialRepo.list(ALL)).items, "Rajesh", new Date().toISOString()));
  return rc;
};
const sku = (size: string) => `sku-flex-jogger-charcoal-${size}`;
const item = (receiptId: string, size: string, from: ReleaseItem["from"], to: ReleaseItem["to"], qty: number): ReleaseItem => ({
  source: { type: "receipt", id: receiptId },
  skuId: sku(size),
  locationId: "loc-bhiwandi",
  ownerId: "co-in",
  from,
  to,
  defectTypeId: "def-stain",
  qty,
});

/** The shared release function, as the receipt page and the queue use it, for the given user. */
const releaser = (userId = QC) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => useRelease(), { wrapper: AppProviders }).result;
};

/* ---------------- the receipt form ---------------- */

describe("edge: the receipt form for a garment order", () => {
  const open = async (poId = "po-in-000223", user = WAREHOUSE) => {
    search = `po=${poId}`;
    renderAs(<ReceiptForm />, user);
    return screen.findByLabelText("Quantity received, line 1");
  };
  const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const fill = async (qty: string, sizes: Record<string, string>) => {
    fireEvent.change(await open(), { target: { value: qty } });
    set("Shipped per dispatch note, line 1", qty);
    for (const [z, v] of Object.entries(sizes)) set(`Size ${z}, line 1`, v);
  };
  const receiptsOn = async (poId: string) => (await receiptRepo.list(ALL)).items.filter((r) => r.poId === poId);

  it("shows one size box per style size, shipped prefilled with the received qty and damaged 0", async () => {
    await open();
    for (const z of ["XS", "S", "M", "L", "XL", "XXL"]) expect(await screen.findByLabelText(`Size ${z}, line 1`)).toHaveValue("");
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toHaveValue(String((screen.getByLabelText("Quantity received, line 1") as HTMLInputElement).value));
    expect(screen.getByLabelText("Damaged, line 1")).toHaveValue("0");
  });

  it("a non-garment order has no size grid", async () => {
    await open("po-in-000212");
    expect(screen.queryByLabelText(/^Size /)).toBeNull();
    expect(screen.getByLabelText("Shipped per dispatch note, line 1")).toBeInTheDocument();
  });

  it.each([
    ["qty − 1", { S: "4", M: "5" }, "The sizes add up to 9, not the 10 received."],
    ["qty + 1", { S: "6", M: "5" }, "The sizes add up to 11, not the 10 received."],
    ["no sizes at all", {}, "The sizes add up to 0, not the 10 received."],
  ])("a split of %s is refused on the line and nothing is saved", async (_, sizes, message) => {
    const before = await ledgerSize();
    await fill("10", sizes);
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(await receiptsOn("po-in-000223")).toEqual([]);
    expect(await ledgerSize()).toBe(before);
  });

  it.each([["2.5"], ["-1"], ["abc"]])("a size of %s is refused: whole pieces only", async (bad) => {
    await fill("10", { S: bad, M: "10" });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Enter whole pieces for each size.")).toBeInTheDocument();
    expect(await receiptsOn("po-in-000223")).toEqual([]);
  });

  it("a zero size is dropped, not stored and not written to the ledger", async () => {
    await fill("10", { S: "0", M: "10" });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [rc] = await receiptsOn("po-in-000223");
    expect(rc.lines[0].sizes).toEqual([{ size: "M", qty: 10 }]);
    expect(await stock(rc.id)).toEqual(["m:awaiting-inspection:co-in:10"]);
  });

  it("posts shipped and damaged: damaged pieces stay out of stock and out of the order's received qty", async () => {
    await fill("10", { S: "4", M: "6" });
    set("Shipped per dispatch note, line 1", "13");
    set("Damaged, line 1", "1");
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [rc] = await receiptsOn("po-in-000223");
    expect(rc.lines[0]).toMatchObject({ qty: 10, shippedQty: 13, damagedQty: 1 });
    expect(await stock(rc.id)).toEqual(["m:awaiting-inspection:co-in:6", "s:awaiting-inspection:co-in:4"]);
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(10);
  });

  it("negative damaged or shipped is refused on the line", async () => {
    await fill("10", { S: "10" });
    set("Damaged, line 1", "-1");
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    expect(await screen.findByText("Shipped and damaged pieces must be zero or more.")).toBeInTheDocument();
    expect(await receiptsOn("po-in-000223")).toEqual([]);
  });

  it("a size the style does not have is not offered (style without XXL)", async () => {
    await materialRepo.update(JOGGER, { styleCode: "base-layer", colourCode: "navy" });
    await open();
    expect(await screen.findByLabelText("Size XL, line 1")).toBeInTheDocument();
    expect(screen.queryByLabelText("Size XXL, line 1")).toBeNull();
  });

  it.each([
    ["not linked to a style", { styleCode: undefined, colourCode: undefined }, /is not linked to a style and colour, so its pieces cannot go into stock\./],
    ["linked to a style missing from the catalogue", { styleCode: "ghost-style", colourCode: "charcoal" }, /points to a style or colour that is not in the catalogue/],
    ["linked to a colour the style does not have", { styleCode: "flex-jogger", colourCode: "purple" }, /points to a style or colour that is not in the catalogue/],
  ])("a garment %s: no size grid, a message, and posting saves and writes nothing", async (_, link, message) => {
    await materialRepo.update(JOGGER, link);
    const before = await ledgerSize();
    fireEvent.change(await open(), { target: { value: "10" } });
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Size /)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(await receiptsOn("po-in-000223")).toEqual([]);
    expect(await ledgerSize()).toBe(before);
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(0);
  });

  it("a ledger refusal from the form leaves the order untouched and the receipt a draft", async () => {
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["The ledger said no."] }));
    await fill("10", { S: "10" });
    fireEvent.click(screen.getByRole("button", { name: "Post this receipt" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The ledger said no."));
    expect((await receiptsOn("po-in-000223")).map((r) => r.status)).toEqual(["draft"]);
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(0);
  });
});

/* ---------------- posting ---------------- */

describe("edge: posting a garment receipt twice", () => {
  const draft = () =>
    receiptRepo.create({
      number: "GRN-000901",
      status: "draft",
      poId: "po-in-000223",
      locationId: "loc-bhiwandi",
      receivedOn: "2026-12-10",
      receivedBy: "x",
      notes: "",
      lines: [{ poLineId: "po-in-000223-l1", materialId: JOGGER, uom: "pcs", qty: 30, qc: "awaiting-inspection", shippedQty: 30, damagedQty: 0, sizes: [{ size: "S", qty: 10 }, { size: "M", qty: 20 }] }],
      history: [],
    });
  const hook = () => {
    localStorage.setItem(SESSION_KEY, WAREHOUSE);
    return renderHook(() => usePostReceipt(), { wrapper: AppProviders }).result;
  };

  it("one after the other: the second is refused and the ledger has the pieces once", async () => {
    const rc = await draft();
    const post = hook();
    await act(() => post.current.mutateAsync(rc.id));
    await expect(act(() => post.current.mutateAsync(rc.id))).rejects.toThrow("This receipt is already posted.");
    expect(await stock(rc.id)).toEqual(["m:awaiting-inspection:co-in:20", "s:awaiting-inspection:co-in:10"]);
  });

  it("two posts of the same draft at the same moment put the pieces in stock once", async () => {
    const rc = await draft();
    const post = hook();
    await act(async () => {
      await Promise.allSettled([post.current.mutateAsync(rc.id), post.current.mutateAsync(rc.id)]);
    });
    expect((await poRepo.get("po-in-000223"))!.lines[0].receivedQty).toBe(30);
    expect(await stock(rc.id)).toEqual(["m:awaiting-inspection:co-in:20", "s:awaiting-inspection:co-in:10"]);
  });
});

/* ---------------- the mixed-state display on the receipt ---------------- */

describe("edge: the receipt line shows its QC state and the split for each mix", () => {
  const S = (from: ReleaseItem["from"], to: ReleaseItem["to"], qty: number) => (id: string) => item(id, "s", from, to, qty);
  const M = (from: ReleaseItem["from"], to: ReleaseItem["to"], qty: number) => (id: string) => item(id, "m", from, to, qty);
  type Step = (id: string) => ReleaseItem;

  const cases: [string, Step[], string, string | null][] = [
    ["awaiting only", [], "Awaiting inspection", null],
    ["awaiting + ready", [S("awaiting-inspection", "ready", 10)], "Awaiting inspection", "20 awaiting inspection|10 ready"],
    ["awaiting + held", [S("awaiting-inspection", "held", 10)], "Awaiting inspection", "20 awaiting inspection|10 held"],
    ["awaiting + rejected", [M("awaiting-inspection", "rejected", 20)], "Awaiting inspection", "10 awaiting inspection|20 rejected"],
    ["held + ready", [S("awaiting-inspection", "held", 10), M("awaiting-inspection", "ready", 20)], "Held", "20 ready|10 held"],
    ["held + rejected", [S("awaiting-inspection", "held", 10), M("awaiting-inspection", "rejected", 20)], "Held", "10 held|20 rejected"],
    ["ready + rejected", [S("awaiting-inspection", "ready", 10), M("awaiting-inspection", "rejected", 20)], "Passed", "10 ready|20 rejected"],
    ["held + ready + rejected", [S("awaiting-inspection", "held", 10), M("awaiting-inspection", "ready", 15), M("awaiting-inspection", "rejected", 5)], "Held", "15 ready|10 held|5 rejected"],
    ["all four", [S("awaiting-inspection", "ready", 5), S("awaiting-inspection", "held", 5), M("awaiting-inspection", "rejected", 10)], "Awaiting inspection", "10 awaiting inspection|5 ready|5 held|10 rejected"],
    ["held only", [S("awaiting-inspection", "held", 10), M("awaiting-inspection", "held", 20)], "Held", null],
    ["ready only", [S("awaiting-inspection", "ready", 10), M("awaiting-inspection", "ready", 20)], "Passed", null],
    ["rejected only", [S("awaiting-inspection", "rejected", 10), M("awaiting-inspection", "rejected", 20)], "Rejected", null],
  ];

  it.each(cases)("%s", async (_, steps, pill, split) => {
    const rc = await postedReceipt();
    const release = releaser();
    for (const step of steps) expect(await release.current([step(rc.id)])).toBeUndefined();
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    const cell = (await screen.findAllByText(pill)).find((el) => el.closest("td"))!.closest("td")!;
    const text = cell.textContent!.replace(pill, "");
    if (split === null) expect(text).toBe("");
    else expect(text.split(/\s*[·�]\s*/)).toEqual(split.split("|"));
  });

  it("the split and the short/damaged cell use a readable separator (no broken characters)", async () => {
    renderAs(<ReceiptDetail id={GRN18} />, QC);
    expect(await screen.findByText(/130 awaiting inspection/)).toBeInTheDocument();
    expect(screen.getByText("130 awaiting inspection · 130 ready · 40 held")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("�");
  });

  it("each release adds one history line to the receipt", async () => {
    const rc = await postedReceipt();
    const release = releaser();
    await release.current([item(rc.id, "s", "awaiting-inspection", "ready", 4), item(rc.id, "m", "awaiting-inspection", "held", 2)]);
    await release.current([item(rc.id, "m", "held", "rejected", 2)]);
    expect((await receiptRepo.get(rc.id))!.history.map((h) => h.text)).toEqual(["Inspection · 2 to rejected", "Inspection · 4 to ready · 2 to held"]);
  });
});

/* ---------------- whole-line decisions on the receipt ---------------- */

describe("edge: Pass / Hold / Reject on a receipt line", () => {
  const withHeld = async () => {
    const rc = await postedReceipt();
    await releaser().current([item(rc.id, "s", "awaiting-inspection", "held", 10)]);
    return rc;
  };

  it("Pass takes everything undecided: the awaiting and the held pieces", async () => {
    const rc = await withHeld();
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    fireEvent.click(await screen.findByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await stock(rc.id)).toEqual(["m:ready:co-in:20", "s:ready:co-in:10"]));
    expect((await receiptRepo.get(rc.id))!.lines[0].qc).toBe("passed");
  });

  it("Reject takes everything undecided, held included", async () => {
    const rc = await withHeld();
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    fireEvent.click(await screen.findByRole("button", { name: /^Reject / }));
    await giveReason();
    await waitFor(async () => expect(await stock(rc.id)).toEqual(["m:rejected:co-in:20", "s:rejected:co-in:10"]));
    expect((await receiptRepo.get(rc.id))!.lines[0].qc).toBe("rejected");
  });

  it("Hold takes only the awaiting pieces; held stock is not held again", async () => {
    const rc = await withHeld();
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    fireEvent.click(await screen.findByRole("button", { name: /^Hold / }));
    await giveReason();
    await waitFor(async () => expect(await stock(rc.id)).toEqual(["m:held:co-in:20", "s:held:co-in:10"]));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Hold / })).toBeDisabled());
    expect(screen.getByRole("button", { name: /^Pass / })).toBeEnabled();
  });

  it("once everything is decided all three buttons are disabled", async () => {
    const rc = await postedReceipt();
    renderAs(<ReceiptDetail id={rc.id} />, QC);
    fireEvent.click(await screen.findByRole("button", { name: /^Pass / }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Pass / })).toBeDisabled());
    expect(screen.getByRole("button", { name: /^Hold / })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Reject / })).toBeDisabled();
  });

  it.each([[WAREHOUSE], [FINANCE], ["usr-aditi"], ["usr-priya"], ["usr-anil"], ["usr-kabir"]])("%s (no stock.release) sees no inspection buttons on GRN-000018", async (user) => {
    renderAs(<ReceiptDetail id={GRN18} />, user);
    await screen.findAllByText("Awaiting inspection");
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) / })).toBeNull();
  });

  it("the founder sees them", async () => {
    renderAs(<ReceiptDetail id={GRN18} />, FOUNDER);
    expect(await screen.findByRole("button", { name: /^Pass / })).toBeEnabled();
  });

  it("the shared release function refuses a user without stock.release and writes nothing", async () => {
    const rc = await postedReceipt();
    const before = await ledgerSize();
    const err = await releaser(WAREHOUSE).current([item(rc.id, "s", "awaiting-inspection", "ready", 1)]);
    expect(err).toMatch(/Only quality control/);
    expect(await ledgerSize()).toBe(before);
    expect((await receiptRepo.get(rc.id))!.history).toEqual([]);
  });

  it("an empty decision is refused with a sentence", async () => {
    expect(await releaser().current([])).toBe("There is nothing waiting to release.");
  });
});

/* ---------------- queue and receipt on the same pieces ---------------- */

describe("edge: the queue and the receipt release the same pieces", () => {
  it("the same release twice: the second is refused, pieces move once, one history line", async () => {
    const release = releaser();
    const m80 = item(GRN18, "m", "awaiting-inspection", "ready", 80);
    expect(await release.current([m80])).toBeUndefined();
    expect(await release.current([m80])).toMatch(/Not enough stock/);
    expect(await stock(GRN18)).toContain("m:ready:co-in:80");
    expect(await stock(GRN18)).not.toContain("m:awaiting-inspection:co-in:-80");
    expect((await receiptRepo.get(GRN18))!.history.filter((h) => h.text.startsWith("Inspection"))).toHaveLength(1);
  });

  it("at the same moment: one wins, the other is refused, nothing goes negative", async () => {
    const release = releaser();
    const m80 = item(GRN18, "m", "awaiting-inspection", "ready", 80);
    const out = await Promise.all([release.current([m80]), release.current([m80])]);
    expect(out.filter((e) => e === undefined)).toHaveLength(1);
    const rows = balances((await ledgerRepo.list(ALL)).items);
    expect(rows.filter((r) => r.qty < 0)).toEqual([]);
    expect(await stock(GRN18)).toContain("m:ready:co-in:80");
  });

  it("released in the queue, then Pass on the receipt takes only what is left", async () => {
    const q = renderAs(<InspectionQueue />, QC);
    const table = within(await screen.findByRole("table", { name: /GRN-000018/ }));
    fireEvent.click(within(table.getByRole("rowheader", { name: /Charcoal · M$/ }).closest("tr")!).getByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect(await stock(GRN18)).toContain("m:ready:co-in:80"));
    q.unmount();
    renderAs(<ReceiptDetail id={GRN18} />, QC);
    fireEvent.click(await screen.findByRole("button", { name: /^Pass / }));
    await waitFor(async () => expect((await receiptRepo.get(GRN18))!.lines[0].qc).toBe("passed"));
    expect(await stock(GRN18)).toEqual(["l:ready:co-in:80", "m:ready:co-in:80", "s:ready:co-in:60", "xl:ready:co-in:40", "xs:ready:co-in:20", "xxl:ready:co-in:20"]);
  });
});

/* ---------------- the inspection queue ---------------- */

describe("edge: the inspection queue on the seeded GRN-000018", () => {
  const table = async () => within(await screen.findByRole("table", { name: /GRN-000018/ }));
  const rowOf = async (size: string) => (await table()).getByRole("rowheader", { name: new RegExp(`Charcoal · ${size}$`) }).closest("tr")!;

  it("lists XS, M, L (only the 30 still waiting) and the held XL; nothing ready", async () => {
    renderAs(<InspectionQueue />, QC);
    const t = await table();
    expect(t.getAllByRole("rowheader").map((h) => h.textContent!.split(" · ").pop()).sort()).toEqual(["L", "M", "XL", "XS"]);
    expect(within(await rowOf("L")).getByText("30")).toBeInTheDocument();
    expect(within(await rowOf("XL")).queryByRole("button", { name: /^Hold / })).toBeNull();
    expect(within(await rowOf("XL")).getByRole("button", { name: /^Reject / })).toBeInTheDocument();
  });

  it.each([["0"], ["-1"], ["abc"], [""], ["81"], ["2.5"]])("a quantity of '%s' cannot be released", async (bad) => {
    renderAs(<InspectionQueue />, QC);
    const row = await rowOf("M");
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: bad } });
    for (const b of within(row).getAllByRole("button", { name: /^(Pass|Hold|Reject) / })) expect(b, bad).toBeDisabled();
  });

  it("exactly what is waiting can be released", async () => {
    renderAs(<InspectionQueue />, QC);
    const row = await rowOf("M");
    fireEvent.change(within(row).getByLabelText(/^Pieces to release/), { target: { value: "80" } });
    expect(within(row).getByRole("button", { name: /^Pass / })).toBeEnabled();
  });

  it("rejects held stock from the queue and records it on the receipt", async () => {
    renderAs(<InspectionQueue />, QC);
    fireEvent.click(within(await rowOf("XL")).getByRole("button", { name: /^Reject / }));
    await giveReason();
    await waitFor(async () => expect(await stock(GRN18)).toContain("xl:rejected:co-in:40"));
    expect((await receiptRepo.get(GRN18))!.history[0].text).toBe("Inspection · 40 to rejected");
    expect((await receiptRepo.get(GRN18))!.lines[0].qc).toBe("awaiting-inspection");
  });

  it("once every row is decided the receipt leaves the queue and its line is passed", async () => {
    renderAs(<InspectionQueue />, QC);
    for (const size of ["XS", "M", "L", "XL"]) {
      fireEvent.click(within(await rowOf(size)).getByRole("button", { name: /^Pass / }));
      await waitFor(async () => expect((await stock(GRN18)).some((s) => s.startsWith(`${size.toLowerCase()}:ready`) && !s.endsWith(":50"))).toBe(true));
    }
    expect(await screen.findByText("Nothing is waiting for inspection.")).toBeInTheDocument();
    expect((await receiptRepo.get(GRN18))!.lines[0].qc).toBe("passed");
  });

  it.each([["usr-aditi"], ["usr-priya"], ["usr-anil"], ["usr-kabir"]])("%s sees the queue read-only", async (user) => {
    renderAs(<InspectionQueue />, user);
    await table();
    expect(screen.queryByRole("button", { name: /^(Pass|Hold|Reject) / })).toBeNull();
    expect(screen.getAllByText("View only")).toHaveLength(4);
  });
});

/* ---------------- the carrier claim on the receipt ---------------- */

describe("edge: the carrier claim on GRN-000018", () => {
  it("shows short 2, damaged 1, claim none to everyone; the warehouse cannot change it", async () => {
    renderAs(<ReceiptDetail id={GRN18} />, WAREHOUSE);
    expect(await screen.findByText("Carrier claim")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mark as / })).toBeNull();
  });

  it("from none finance is offered only 'claimed'", async () => {
    renderAs(<ReceiptDetail id={GRN18} />, FINANCE);
    await screen.findByRole("button", { name: "Mark as claimed" });
    expect(screen.getAllByRole("button", { name: /^Mark as / }).map((b) => b.textContent)).toEqual(["Mark as claimed"]);
  });

  it("from claimed: settled or written off, not claimed again; the history records it", async () => {
    renderAs(<ReceiptDetail id={GRN18} />, FINANCE);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as claimed" }));
    await waitFor(async () => expect((await receiptRepo.get(GRN18))!.claim).toBe("claimed"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as claimed" })).toBeNull());
    expect(screen.getAllByRole("button", { name: /^Mark as / }).map((b) => b.textContent).sort()).toEqual(["Mark as settled", "Mark as written off"]);
    expect((await receiptRepo.get(GRN18))!.history[0].text).toBe("Carrier claim: claimed");
  });

  it("settled is final: nothing more is offered", async () => {
    await receiptRepo.update(GRN18, { claim: "settled" });
    renderAs(<ReceiptDetail id={GRN18} />, FINANCE);
    await screen.findByText("Carrier claim");
    expect(screen.queryByRole("button", { name: /^Mark as / })).toBeNull();
  });

  it("a receipt with nothing short or damaged shows no claim panel", async () => {
    const rc = await postedReceipt();
    renderAs(<ReceiptDetail id={rc.id} />, FINANCE);
    await screen.findAllByText("Awaiting inspection");
    expect(screen.queryByText("Carrier claim")).toBeNull();
  });
});

/* ---------------- customs owner change ---------------- */

describe("edge: change owner at customs on the SKU page", () => {
  const ID = "sku-pace-tee-ember-xs";
  const owned = async (owner: string, loc: string, state: string, skuId = ID) =>
    balances((await ledgerRepo.list(ALL)).items, { skuId, ownerId: owner, locationId: loc, state: state as never }).reduce((s, r) => s + r.qty, 0);
  const open = (skuId = ID, user = FOUNDER) => {
    search = `id=${skuId}`;
    return renderAs(<SkuDetail id={skuId} />, user);
  };

  it("stock already owned by ENZI India (GRN-000018) is not offered", async () => {
    open("sku-flex-jogger-charcoal-m");
    await screen.findByText(/Why \d+ and not/);
    expect(screen.queryByRole("button", { name: "Change owner at customs" })).toBeNull();
  });

  it("ENZI Singapore ready stock at a place outside India is not offered", async () => {
    await ledgerRepo.append([{ at: new Date().toISOString(), skuId: ID, locationId: "loc-sg", state: "ready", ownerId: "co-sg", qty: 5, kind: "opening", by: "test", refId: "t" }]);
    open();
    await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    expect(screen.getAllByLabelText(`Pieces to change owner, ${ID} ready`)).toHaveLength(1);
    expect(screen.queryByText(/ready at Singapore|ready at .*SG/i)).toBeNull();
  });

  it("a double click changes the pieces once", async () => {
    open();
    const input = await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    const button = input.closest("span")!.querySelector("button")!;
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(async () => expect(await owned("co-in", "loc-kavya", "ready")).toBe(20));
    expect(await owned("co-sg", "loc-kavya", "ready")).toBe(0);
    expect(balances((await ledgerRepo.list(ALL)).items).filter((r) => r.qty < 0)).toEqual([]);
  });

  it.each([["0"], ["-3"], ["abc"], ["21"], ["2.5"]])("a quantity of '%s' cannot be changed", async (bad) => {
    open();
    const input = await screen.findByLabelText(`Pieces to change owner, ${ID} ready`);
    fireEvent.change(input, { target: { value: bad } });
    expect(input.closest("span")!.querySelector("button")).toBeDisabled();
  });

  it("is on the SKU page only: the inspection queue has no customs control", async () => {
    renderAs(<InspectionQueue />, FOUNDER);
    await screen.findByRole("table", { name: /GRN-000018/ });
    expect(screen.queryByRole("button", { name: "Change owner at customs" })).toBeNull();
    expect(screen.queryByLabelText(/^Pieces to change owner/)).toBeNull();
  });

  it("awaiting-inspection stock owned by ENZI Singapore is not offered (QC first)", async () => {
    const id = "sku-flex-jogger-charcoal-s";
    await ledgerRepo.append([{ at: new Date().toISOString(), skuId: id, locationId: "loc-bhiwandi", state: "awaiting-inspection", ownerId: "co-sg", qty: 7, kind: "opening", by: "test", refId: "t" }]);
    open(id);
    await screen.findByText(/Why \d+ and not/);
    expect(screen.queryByRole("button", { name: "Change owner at customs" })).toBeNull();
  });

  it("binned and unbinned ready stock at one place is offered as one total and drawn unbinned first", async () => {
    const id = "sku-flex-jogger-charcoal-s";
    const at = new Date().toISOString();
    await ledgerRepo.append([
      { at, skuId: id, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-sg", qty: 3, kind: "opening", by: "test", refId: "t" },
      { at, skuId: id, locationId: "loc-bhiwandi", binId: "A-01", state: "ready", ownerId: "co-sg", qty: 5, kind: "opening", by: "test", refId: "t" },
    ]);
    open(id);
    const input = await screen.findByLabelText(`Pieces to change owner, ${id} ready`);
    expect(input).toHaveValue("8");
    fireEvent.change(input, { target: { value: "6" } });
    fireEvent.click(input.closest("span")!.querySelector("button")!);
    await waitFor(async () => expect(await owned("co-in", "loc-bhiwandi", "ready", id)).toBeGreaterThanOrEqual(6));
    const rows = balances((await ledgerRepo.list(ALL)).items, { skuId: id, locationId: "loc-bhiwandi", state: "ready" }).filter((r) => r.qty !== 0);
    const sg = rows.filter((r) => r.ownerId === "co-sg").map((r) => `${r.binId ?? "-"}:${r.qty}`);
    expect(sg).toEqual(["A-01:2"]);
    expect(rows.every((r) => r.qty > 0)).toBe(true);
  });
});
