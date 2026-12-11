// S4.3.2 edges: /m/putaway (scan item -> suggested bin -> scan bin -> qty -> planPutaway) and the shared usePutawayPost hook.
import { skusOf } from "@enzi/domain/product/style";
import { binMove } from "@enzi/domain/stock/ledger";
import { putawayQueue, type PutawayRow } from "@enzi/domain/warehouse/putaway";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HandheldLayout from "@/app/(handheld)/m/layout";
import PutawayPage from "@/app/(handheld)/m/putaway/page";
import { resetAll } from "@/src/data/local-store";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";

import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { usePutaway, usePutawayPost, type PutawayResult } from "../../warehouse/putaway/data";
import { HandheldPutaway } from "./putaway";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/m/putaway", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  localStorage.clear();
  resetAll();
  vi.restoreAllMocks();
  replace.mockClear();
});

const BH = "loc-bhiwandi";
const WAREHOUSE = "usr-rajesh";
const SAGE_M = "sku-flex-jogger-sage-m"; // 16 ready, ENZI India, no bin, suggested A-02-03
const AT = "2026-12-11T10:00:00.000Z";
const ITEM = "Scan an item";
const BIN = "Scan the bin";
const ledger = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const queue = async () => putawayQueue(await ledger(), BH);
const scan = (label: string, code: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const codeOf = async (skuId: string) => (await styleRepo.list({ pageSize: 10_000 })).items.flatMap(skusOf).find((s) => s.id === skuId)!.code;
const editBins = async (fn: (bins: { code: string; zone: string; maxPieces?: number; oneStyleColour?: boolean }[]) => unknown[]) => {
  const loc = (await locationRepo.get(BH))!;
  await locationRepo.update(BH, { bins: fn(loc.bins as never) } as never);
};
const noBadText = () => expect(document.body.textContent).not.toMatch(/undefined|NaN|null/);
const putAway = () => screen.getByRole("button", { name: "Put away" });
/** Opens the scanner as the warehouse user and scans Sage M to the bin step. */
const toBinStep = async (user = WAREHOUSE) => {
  renderAs(<HandheldPutaway />, user);
  await screen.findByLabelText(ITEM);
  scan(ITEM, SAGE_M);
  await screen.findByLabelText(BIN);
};

describe("/m/putaway: who may open it", () => {
  it.each([
    ["qc", "usr-meera"],
    ["auditor", "usr-anil"],
    ["sourcing", "usr-aditi"],
  ])("%s sees the refusal and no scan field", async (_, id) => {
    renderAs(<HandheldPutaway />, id);
    expect(await screen.findByText("You can't put stock away here.")).toBeInTheDocument();
    expect(screen.queryByLabelText(ITEM)).toBeNull();
  });

  it("a store user (their store has no bins) gets the refusal, not Bhiwandi's scanner", async () => {
    renderAs(<HandheldPutaway />, "usr-priya");
    expect(await screen.findByText("You can't put stock away here.")).toBeInTheDocument();
    expect(screen.queryByLabelText(ITEM)).toBeNull();
  });

  it("a warehouse user with no warehouse bins anywhere gets the refusal", async () => {
    await editBins(() => []);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    expect(await screen.findByText("You can't put stock away here.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("founder gets the scanner", async () => {
    renderAs(<HandheldPutaway />, "usr-sujith");
    expect(await screen.findByLabelText(ITEM)).toBeInTheDocument();
  });

  it("signed out: the route renders nothing and goes to /sign-in", () => {
    const { container } = render(
      <HandheldLayout>
        <PutawayPage />
      </HandheldLayout>,
    );
    expect(container.textContent).toBe("");
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });
});

describe("/m/putaway: item scan", () => {
  it("a SKU code in lower case with spaces finds the queue row", async () => {
    const code = await codeOf(SAGE_M);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, `  ${code.toLowerCase()}  `);
    expect(await screen.findByText(/16 waiting/)).toBeInTheDocument();
    expect(screen.getByLabelText("Suggested bins")).toHaveTextContent("Go to A-02-03");
    noBadText();
  });

  it("a bin code scanned before an item is 'Nothing of this item waits for a bin' and no bin step opens", async () => {
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, "A-02-03");
    expect(await screen.findByText("Nothing of this item waits for a bin")).toBeInTheDocument();
    expect(screen.queryByLabelText(BIN)).toBeNull();
  });

  it("a whitespace-only scan does nothing", async () => {
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, "   ");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(ITEM)).toBeInTheDocument();
  });

  it("scanning another item at the bin step switches to that item", async () => {
    await toBinStep();
    scan(BIN, "sku-flex-jogger-charcoal-l");
    expect(await screen.findByText(/58 waiting/)).toBeInTheDocument();
    expect(screen.queryByText(/16 waiting/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(BIN)).toBeInTheDocument();
    noBadText();
  });

  it("several queue rows: buttons pick one; Back returns to the item scan", async () => {
    await ledgerRepo.append([{ skuId: SAGE_M, locationId: BH, ownerId: "co-in", lotId: "LOT-EDGE", state: "ready", qty: 3, kind: "opening", at: AT, by: "t", refId: "edge-lot" } as never]);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, SAGE_M);
    expect(await screen.findByRole("button", { name: /3 · ready · lot LOT-EDGE/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^16 · ready$/ })).toBeInTheDocument();
    noBadText();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByLabelText(ITEM)).toBeInTheDocument();
  });
});

describe("/m/putaway: bin scan checks", () => {
  it("a bin code in lower case resolves to the real bin", async () => {
    await toBinStep();
    scan(BIN, "a-02-03");
    expect(await screen.findByText("Bin A-02-03")).toBeInTheDocument();
  });

  it("room for 1 but not the full row: the scan passes, Put away shows the banner and writes nothing; fewer pieces then go in", async () => {
    await editBins((bins) => bins.map((b) => (b.code === "A-02-03" ? { ...b, maxPieces: 40 } : b))); // room for 5
    await toBinStep();
    scan(BIN, "A-02-03");
    await screen.findByText("Bin A-02-03");
    const before = (await ledger()).length;
    fireEvent.click(putAway());
    expect(await screen.findByRole("alert")).toHaveTextContent("Bin A-02-03 has room for 5 more pieces, not 16.");
    expect((await ledger()).length).toBe(before);
    expect(screen.queryByRole("status")).toBeNull();
    for (let i = 0; i < 11; i++) fireEvent.click(screen.getByRole("button", { name: "One fewer" }));
    expect(screen.getByLabelText("Quantity")).toHaveTextContent("5");
    fireEvent.click(putAway());
    expect(await screen.findByRole("status")).toHaveTextContent("5 of");
    expect((await queue()).find((r) => r.skuId === SAGE_M)?.qty).toBe(11);
  });

  it("a full bin is refused at the scan with the room sentence", async () => {
    await editBins((bins) => bins.map((b) => (b.code === "A-01-06" ? { ...b, maxPieces: 70 } : b)));
    await toBinStep();
    scan(BIN, "A-01-06");
    expect(await screen.findByText("Bin A-01-06 has room for 0 more pieces, not 1.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put away" })).toBeNull();
  });

  it("a one-style-colour bin holding another style-colour is refused at the scan", async () => {
    await editBins((bins) => bins.map((b) => (b.code === "A-01-06" ? { ...b, oneStyleColour: true } : b)));
    await toBinStep();
    scan(BIN, "A-01-06");
    expect(await screen.findByText("Bin A-01-06 holds one style and colour only.")).toBeInTheDocument();
  });

  it("a bin of another place is refused and writes nothing", async () => {
    await locationRepo.update("loc-store-bandra", { zones: [{ code: "S", name: "Shop floor", kind: "storage" }], bins: [{ code: "S-01-01", zone: "S" }] } as never);
    await toBinStep();
    const before = (await ledger()).length;
    scan(BIN, "s-01-01");
    expect(await screen.findByText("Choose bins that belong to this place.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Put away" })).toBeNull();
    expect((await ledger()).length).toBe(before);
  });
});

describe("/m/putaway: quantity", () => {
  it("- stops at 1 (never 0) and + stops at the row quantity", async () => {
    await ledgerRepo.append([{ skuId: "sku-flex-jogger-sage-xl", locationId: BH, ownerId: "co-in", lotId: "LOT-Q", state: "ready", qty: 3, kind: "opening", at: AT, by: "t", refId: "edge-q" } as never]);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, "sku-flex-jogger-sage-xl");
    const pick = await screen.findAllByRole("button", { name: /lot LOT-Q/ }).catch(() => []);
    if (pick[0]) fireEvent.click(pick[0]);
    await screen.findByLabelText(BIN);
    scan(BIN, "A-02-03");
    const q = await screen.findByLabelText("Quantity");
    expect(q).toHaveTextContent("3");
    const plus = screen.getByRole("button", { name: "One more" });
    const minus = screen.getByRole("button", { name: "One fewer" });
    expect(plus).toBeDisabled();
    fireEvent.click(plus);
    expect(q).toHaveTextContent("3");
    fireEvent.click(minus);
    fireEvent.click(minus);
    expect(q).toHaveTextContent("1");
    expect(minus).toBeDisabled();
    fireEvent.click(minus);
    expect(q).toHaveTextContent("1");
    noBadText();
  });
});

describe("/m/putaway: posting", () => {
  it("a triple click on Put away writes one append of one pair", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    await toBinStep();
    scan(BIN, "A-02-03");
    await screen.findByText("Bin A-02-03");
    const button = putAway();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("16 of");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0].map((m) => [m.binId, m.qty])).toEqual([[undefined, -16], ["A-02-03", 16]]);
    expect(screen.getByRole("status").textContent).toMatch(/put away in A-02-03$/);
    noBadText();
  });

  it("the row was put away elsewhere before posting: refused as a banner, nothing written, no status", async () => {
    await toBinStep();
    scan(BIN, "A-02-03");
    await screen.findByText("Bin A-02-03");
    await ledgerRepo.append(binMove({ skuId: SAGE_M, locationId: BH, ownerId: "co-in", state: "ready", qty: 16, toBin: "A-02-03", at: AT, by: "other", refType: "bin-move", refId: "edge-other" }));
    const before = (await ledger()).length;
    fireEvent.click(putAway());
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).not.toBe("");
    expect(banner.textContent).not.toBe("The pieces could not be put away.");
    expect((await ledger()).length).toBe(before);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a lot row keeps its lot on both legs", async () => {
    await ledgerRepo.append([{ skuId: SAGE_M, locationId: BH, ownerId: "co-in", lotId: "LOT-EDGE", state: "ready", qty: 3, kind: "opening", at: AT, by: "t", refId: "edge-lot" } as never]);
    renderAs(<HandheldPutaway />, WAREHOUSE);
    await screen.findByLabelText(ITEM);
    scan(ITEM, SAGE_M);
    fireEvent.click(await screen.findByRole("button", { name: /lot LOT-EDGE/ }));
    expect(await screen.findByText(/3 waiting/)).toBeInTheDocument();
    scan(BIN, "A-02-03");
    await screen.findByText("Bin A-02-03");
    fireEvent.click(putAway());
    await screen.findByRole("status");
    const legs = (await ledger()).filter((m) => m.refId?.startsWith("put-") && m.lotId === "LOT-EDGE");
    expect(legs.map((m) => [m.binId, m.qty])).toEqual([[undefined, -3], ["A-02-03", 3]]);
    expect((await queue()).some((r) => r.lotId === "LOT-EDGE")).toBe(false);
  });
});

describe("usePutawayPost (shared hook)", () => {
  it("a second call while one runs resolves { busy: true } at once and appends nothing extra", async () => {
    const results: PutawayResult[] = [];
    let release!: () => void;
    const real = ledgerRepo.append.bind(ledgerRepo);
    const spy = vi.spyOn(ledgerRepo, "append").mockImplementation((b) => new Promise((ok) => (release = () => ok(real(b)))) as never);
    let fire: (() => void) | undefined;
    function Harness() {
      const d = usePutaway();
      const { put } = usePutawayPost(d);
      const row = d.queue.find((r: PutawayRow) => r.skuId === SAGE_M);
      useEffect(() => {
        if (row) fire = () => void [put(row, [{ binId: "A-02-03", qty: 16 }]), put(row, [{ binId: "A-02-03", qty: 16 }])].forEach((p) => p.then((r) => results.push(r)));
      });
      return null;
    }
    renderAs(<Harness />, WAREHOUSE);
    await waitFor(() => expect(fire).toBeDefined());
    act(() => fire!());
    await waitFor(() => expect(results).toEqual([{ busy: true }]));
    release();
    await waitFor(() => expect(results).toEqual([{ busy: true }, undefined]));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("a refusal from planPutaway comes back as the sentence and nothing is appended", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    let result: PutawayResult | null = null;
    function Harness() {
      const d = usePutaway();
      const { put } = usePutawayPost(d);
      const row = d.queue.find((r: PutawayRow) => r.skuId === SAGE_M);
      useEffect(() => {
        if (row && result === null) {
          result = "pending";
          void put(row, [{ binId: "R-01-03", qty: 16 }]).then((r) => (result = r));
        }
      });
      return null;
    }
    renderAs(<Harness />, WAREHOUSE);
    await waitFor(() => expect(result).toBe("This bin is in the wrong zone: ready stock goes to a storage zone."));
    expect(spy).not.toHaveBeenCalled();
  });
});
