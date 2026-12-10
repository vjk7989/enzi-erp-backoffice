import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Rfq } from "@enzi/domain/procurement/quote-request";
import { poRepo } from "../purchase-orders/data";
import { QuoteCompare } from "./compare";
import { quoteRepo } from "./data";
import { QuoteDetail } from "./detail";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const as = (userId: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

const CHARCOAL = "French terry 280 gsm · Charcoal";
const NAVY = "French terry 280 gsm · Navy";
const VIEW_ONLY = "You can view this but not change it.";
const pick = (line: string, supplier: string) => fireEvent.click(screen.getByRole("radio", { name: `Award ${line} to ${supplier}` }));
const awardBtn = () => screen.getByRole("button", { name: "Award" });
const allPos = async () => (await poRepo.list({ pageSize: 500 })).items;
const rfq1 = async () => (await quoteRepo.get("rfq-001"))!;
const patchRfq = async (patch: Partial<Rfq>) => quoteRepo.update("rfq-001", patch);

/** Adds a third line "Drawcord" to rfq-001, quoted by Shree (INR 9) and Bursa (USD 0.1, the cheaper in rupees) unless `rates` says otherwise. */
const addDrawcord = async (rates: { shree?: number; bursa?: number } = { shree: 9, bursa: 0.1 }) => {
  const r = await rfq1();
  await patchRfq({
    lines: [...r.lines, { id: "l3", description: "Drawcord", qty: 100, uom: "m", materialId: "mat-drw-cot-140" }],
    quotes: r.quotes.map((q) => {
      const rate = q.supplierId === "sup-shree" ? rates.shree : q.supplierId === "sup-bursa" ? rates.bursa : undefined;
      return rate === undefined ? q : { ...q, rates: { ...q.rates, l3: rate } };
    }),
  } as never);
};

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("edge: per-line award creates one draft PO per supplier", () => {
  it("3 lines across 2 suppliers: exactly 2 drafts, each with only its lines, rates and currency", async () => {
    await addDrawcord();
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` });
    pick(CHARCOAL, "Bursa Dokuma Mills");
    pick(NAVY, "Shree Textiles Surat");
    pick("Drawcord", "Bursa Dokuma Mills");
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("2 draft purchase orders are ready")));
    const r = await rfq1();
    expect(r.awards).toEqual({ l1: "sup-bursa", l2: "sup-shree", l3: "sup-bursa" });
    expect(r.poIds).toHaveLength(2);
    const pos = await allPos();
    expect(pos).toHaveLength(before + 2);
    const made = r.poIds!.map((id) => pos.find((p) => p.id === id)!);
    const bursa = made.find((p) => p.supplierId === "sup-bursa")!;
    const shree = made.find((p) => p.supplierId === "sup-shree")!;
    expect(bursa).toMatchObject({ status: "draft", currency: "USD", fxRate: 83.6 });
    expect(bursa.lines.map((l) => [l.materialId, l.qty, l.rate])).toEqual([
      ["mat-try-charcoal", 500, 6.1],
      ["mat-drw-cot-140", 100, 0.1],
    ]);
    expect(shree).toMatchObject({ status: "draft", currency: "INR", fxRate: 1 });
    expect(shree.lines.map((l) => [l.materialId, l.qty, l.rate])).toEqual([["mat-try-navy", 400, 540]]);
  });

  it("all lines to one supplier: 1 draft with the accepted defaults (co-in, first warehouse, tax and tolerance 5 %)", async () => {
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    // Default picks: Bursa is cheapest on both lines.
    await screen.findByRole("radio", { name: `Award ${NAVY} to Bursa Dokuma Mills` });
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("1 draft purchase order is ready")));
    const r = await rfq1();
    expect(r).toMatchObject({ status: "awarded", awardedSupplierId: "sup-bursa", awards: { l1: "sup-bursa", l2: "sup-bursa" } });
    expect(r.poIds).toHaveLength(1);
    expect(await allPos()).toHaveLength(before + 1);
    const po = (await allPos()).find((p) => p.id === r.poIds![0])!;
    expect(po).toMatchObject({ status: "draft", companyId: "co-in", deliverToId: "loc-bhiwandi", orderDate: "2026-12-10", supplierId: "sup-bursa" });
    expect(po.lines.every((l) => l.taxPct === 5 && l.tolerancePct === 5 && l.receivedQty === 0 && l.invoicedQty === 0)).toBe(true);
    // Due on the quoted lead time (35 days).
    expect(po.lines.map((l) => l.dueDate)).toEqual(["2027-01-14", "2027-01-14"]);
    expect(po.notes).toContain("RFQ-000001");
    expect(po.notes).toContain("cheapest");
  });

  it("the request links to every PO it created", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` });
    pick(NAVY, "Shree Textiles Surat");
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("2 draft purchase orders are ready")));
    const r = await rfq1();
    const pos = await allPos();
    for (const id of r.poIds!) {
      const number = pos.find((p) => p.id === id)!.number;
      expect(await screen.findByRole("link", { name: number })).toHaveAttribute("href", expect.stringContaining(id));
    }
    expect(new Set(r.poIds!.map((id) => pos.find((p) => p.id === id)!.number)).size).toBe(2);
  });

  it("a line nobody quoted: nothing is awarded and the message names the line", async () => {
    await addDrawcord({});
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` });
    // No whole-quote award either: no quote covers every line.
    expect(screen.queryAllByRole("button", { name: /^Award everything to/ })).toHaveLength(0);
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('"Drawcord"')));
    expect((await rfq1()).status).toBe("quotes-in");
    expect(await allPos()).toHaveLength(before);
  });

  it("neither cheapest nor fastest without a note is refused; with a typed note it goes through and the note is on the PO", async () => {
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${CHARCOAL} to Shree Textiles Surat` });
    // Shree on Charcoal: Bursa is cheaper and Kavya faster.
    pick(CHARCOAL, "Shree Textiles Surat");
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("Say why Shree Textiles Surat was chosen")));
    expect((await rfq1()).status).toBe("quotes-in");
    expect(await allPos()).toHaveLength(before);

    fireEvent.change(screen.getByLabelText(/Why this supplier/), { target: { value: "One dye lot for both shades" } });
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("is awarded")));
    const r = await rfq1();
    const shree = (await allPos()).find((p) => r.poIds!.includes(p.id) && p.supplierId === "sup-shree")!;
    expect(shree.notes).toContain("Chosen: One dye lot for both shades");
    expect(r.comparisonNote).toBe("One dye lot for both shades");
  });

  it("reject reasons are saved per losing supplier; a blank one saves nothing", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Bursa Dokuma Mills` });
    // Defaults: Bursa wins both, so Shree and Kavya are losers with a reason box each; Bursa has none.
    expect(screen.queryByLabelText(/Why not Bursa/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Why not Shree/), { target: { value: "  Dearer on both  " } });
    fireEvent.change(screen.getByLabelText(/Why not Kavya/), { target: { value: "   " } });
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("is awarded")));
    const r = await rfq1();
    const reason = (id: string) => r.quotes.find((q) => q.supplierId === id)?.rejectReason;
    expect(reason("sup-shree")).toBe("Dearer on both");
    expect(reason("sup-kavya")).toBeUndefined();
    expect(reason("sup-bursa")).toBeUndefined();
    expect(await screen.findByText(/Shree Textiles Surat was not chosen: Dearer on both/)).toBeInTheDocument();
  });

  it("moving a line to a supplier removes their reason box (they are no longer a loser)", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByLabelText(/Why not Shree/);
    pick(NAVY, "Shree Textiles Surat");
    await waitFor(() => expect(screen.queryByLabelText(/Why not Shree/)).toBeNull());
    expect(screen.getByLabelText(/Why not Kavya/)).toBeInTheDocument();
  });
});

describe("edge: awarding twice", () => {
  it("after a per-line award no Award or radio remains, and the detail page does not offer another PO", async () => {
    const view = as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Bursa Dokuma Mills` });
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("is awarded")));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Award" })).toBeNull());
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    view.unmount();
    as("usr-aditi", <QuoteDetail id="rfq-001" />);
    await screen.findByRole("heading", { level: 1 });
    await screen.findByRole("link", { name: "See the comparison" });
    expect(screen.queryByRole("link", { name: "Raise the purchase order" })).toBeNull();
  });

  it("a fast double click awards once: only one set of draft POs is created", async () => {
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` });
    pick(NAVY, "Shree Textiles Surat");
    fireEvent.click(awardBtn());
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("is awarded")));
    await new Promise((r) => setTimeout(r, 200));
    expect(await allPos()).toHaveLength(before + 2);
    expect((await rfq1()).poIds).toHaveLength(2);
  });
});

describe("edge: expiry in the compare grid", () => {
  it("on the last valid day (30 June, 23:59 local) Bursa can still win", async () => {
    vi.setSystemTime(new Date(2027, 5, 30, 23, 59));
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    expect(await screen.findByRole("button", { name: "Award everything to Bursa Dokuma Mills" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: `Award ${CHARCOAL} to Bursa Dokuma Mills` })).not.toBeDisabled();
    expect(screen.queryByText("Expired")).toBeNull();
  });

  it("just after local midnight Bursa is expired: labelled, radios disabled, whole award hidden, defaults move away", async () => {
    vi.setSystemTime(new Date(2027, 6, 1, 0, 1));
    // Seed quotes all end 30 June; keep Shree and Kavya valid so only Bursa has lapsed.
    const r = await rfq1();
    await patchRfq({ quotes: r.quotes.map((q) => (q.supplierId === "sup-bursa" ? q : { ...q, validUntil: "2027-07-31" })) });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    const radio = await screen.findByRole("radio", { name: `Award ${CHARCOAL} to Bursa Dokuma Mills` });
    expect(radio).toBeDisabled();
    expect(radio).not.toBeChecked();
    expect(screen.getByRole("radio", { name: `Award ${NAVY} to Bursa Dokuma Mills` })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Award everything to Bursa Dokuma Mills" })).toBeNull();
    expect(screen.getByRole("button", { name: "Award everything to Shree Textiles Surat" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` })).toBeChecked();
    expect(screen.getAllByText("Expired").length).toBeGreaterThan(0);
  });

  it("all quotes expired: no whole award, and Award is refused without creating anything", async () => {
    vi.setSystemTime(new Date(2027, 6, 2, 9, 0));
    const before = (await allPos()).length;
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByRole("radio", { name: `Award ${NAVY} to Shree Textiles Surat` });
    expect(screen.queryAllByRole("button", { name: /^Award everything to/ })).toHaveLength(0);
    expect(screen.getAllByRole("radio").every((r) => (r as HTMLInputElement).disabled)).toBe(true);
    fireEvent.click(awardBtn());
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await rfq1()).status).toBe("quotes-in");
    expect(await allPos()).toHaveLength(before);
  });
});

describe("edge: late quotes in the compare grid", () => {
  it("received on the answer-by date is not late; the day after is", async () => {
    const r = await rfq1(); // due 2026-12-12
    await patchRfq({
      quotes: r.quotes.map((q) =>
        q.supplierId === "sup-shree" ? { ...q, receivedAt: "2026-12-12" } : q.supplierId === "sup-bursa" ? { ...q, receivedAt: "2026-12-13" } : q,
      ),
    });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await screen.findByText("Quote received");
    expect(screen.getAllByText(/^Late \(answer was due/)).toHaveLength(1);
  });
});

describe("edge: last paid chip", () => {
  it("shows the percentage against the latest committed PO, rounded", async () => {
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    // Navy last paid ₹395 (PO-IN-000214); Shree quotes ₹540 → +37 %.
    expect(await screen.findByText(/\+37% vs last paid/)).toBeInTheDocument();
    // Charcoal last paid USD 5.1 × 83.6 = ₹426.36; Bursa 6.1 × 83.6 = ₹509.96 → +20 %.
    expect(screen.getByText(/\+20% vs last paid/)).toBeInTheDocument();
  });

  it("exactly the last price says 'same as last'", async () => {
    const r = await rfq1();
    await patchRfq({ quotes: r.quotes.map((q) => (q.supplierId === "sup-shree" ? { ...q, rates: { ...q.rates, l2: 395 } } : q)) });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    expect(await screen.findByText(/same as last/)).toBeInTheDocument();
  });

  it("a cheaper quote shows a minus sign", async () => {
    const r = await rfq1();
    await patchRfq({ quotes: r.quotes.map((q) => (q.supplierId === "sup-shree" ? { ...q, rates: { ...q.rates, l2: 355.5 } } : q)) });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    expect(await screen.findByText(/−10% vs last paid/)).toBeInTheDocument();
  });

  it("a material bought only on draft or cancelled POs shows no chip", async () => {
    const r = await rfq1();
    // mat-rib-bone only appears on a draft PO.
    await patchRfq({ lines: r.lines.map((l) => (l.id === "l2" ? { ...l, materialId: "mat-rib-bone" } : l)) });
    as("usr-aditi", <QuoteCompare id="rfq-001" />);
    await waitFor(() => expect(screen.getAllByText(/Last paid/)).toHaveLength(3)); // only the 3 Charcoal quotes
  });
});

describe("edge: RBAC on the per-line award", () => {
  it.each([
    ["auditor", "usr-anil"],
    ["designer", "usr-kabir"],
    ["finance", "usr-farah"],
  ])("%s sees the grid read-only: no radios, no Award, no reason boxes", async (_role, id) => {
    as(id, <QuoteCompare id="rfq-001" />);
    expect(await screen.findByText(VIEW_ONLY)).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Award" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Award everything to/ })).toHaveLength(0);
    expect(screen.queryByLabelText(/Why not/)).toBeNull();
    expect(screen.queryByLabelText(/Why this supplier/)).toBeNull();
    // The comparison data is still visible.
    expect(screen.getByText("Payment terms")).toBeInTheDocument();
    expect(screen.getByText("Quote received")).toBeInTheDocument();
  });

  it.each([
    ["sourcing", "usr-aditi"],
    ["founder", "usr-sujith"],
  ])("%s (quote.award) gets the radios and the Award button", async (_role, id) => {
    as(id, <QuoteCompare id="rfq-001" />);
    expect(await screen.findByRole("button", { name: "Award" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").length).toBe(5); // 3 Charcoal + 2 Navy quotes
    expect(screen.queryByText(VIEW_ONLY)).toBeNull();
  });
});
