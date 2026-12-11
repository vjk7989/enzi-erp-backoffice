// S2.3.2 edge cases: the receipt-claim attention item (owner, deadline, when it shows) and the seeded GRN-000018 on Today.
import { render, screen } from "@testing-library/react";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";
import { TodayScreen } from "./today";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/today", useRouter: () => ({ push: vi.fn() }) }));

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const omar: Person = { id: "u-om", name: "Omar", role: "finance" };
const rajesh: Person = { id: "u-r", name: "Rajesh", role: "warehouse" };

const receipt = (over: Partial<Receipt> = {}, line: Partial<Receipt["lines"][number]> = {}): Receipt => ({
  id: "rcp-9",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000009",
  status: "posted",
  poId: "po",
  locationId: "loc-bhiwandi",
  receivedOn: "2026-12-09",
  receivedBy: "x",
  notes: "",
  history: [],
  lines: [{ poLineId: "l", materialId: "m", uom: "pcs", qty: 90, qc: "awaiting-inspection", shippedQty: 100, damagedQty: 4, ...line }],
  ...over,
});
const build = (receipts: Receipt[], users: Person[] = [founder, farah, omar, rajesh], user: Person = farah) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, receipts, supplierName: () => "", materialName: () => "" } as AttentionData, user, TODAY);
const claims = (...a: Parameters<typeof build>) => build(...a).filter((i) => i.kind === "receipt-claim");

describe("edge: who owns the claim", () => {
  it("the first finance user in the list, not the second, and not the founder", () => {
    expect(claims([receipt()])[0].ownerId).toBe("u-fa");
    expect(claims([receipt()], [founder, omar, farah])[0].ownerId).toBe("u-om");
  });

  it("is on the first finance user's own list only", () => {
    const all = claims([receipt()]);
    expect(itemsFor(all, farah)).toHaveLength(1);
    expect(itemsFor(all, omar)).toEqual([]);
    expect(itemsFor(all, rajesh)).toEqual([]);
  });
});

describe("edge: the deadline is the receipt date + 3 days", () => {
  it.each([
    ["2026-12-08", "2026-12-11"],
    ["2026-11-28", "2026-12-01"],
    ["2026-11-30", "2026-12-03"],
    ["2026-12-29", "2027-01-01"],
    ["2026-12-31", "2027-01-03"],
    ["2027-02-26", "2027-03-01"],
    ["2028-02-26", "2028-02-29"],
    ["2028-02-27", "2028-03-01"],
  ])("received %s → due %s", (receivedOn, due) => {
    expect(claims([receipt({ receivedOn })])[0].dueAt).toBe(due);
  });
});

describe("edge: when the claim item shows", () => {
  it("short 0 but damaged > 0: the item exists", () => {
    const [item] = claims([receipt({}, { qty: 99, shippedQty: 100, damagedQty: 1 })]);
    expect(item.title).toBe("Receipt GRN-000009 short 0 / damaged 1: claim from the carrier");
  });

  it("shipped not recorded and nothing damaged: no item, however few arrived", () => {
    expect(claims([receipt({}, { qty: 1, shippedQty: undefined, damagedQty: undefined })])).toEqual([]);
    expect(claims([receipt({}, { qty: 1, shippedQty: undefined, damagedQty: 0 })])).toEqual([]);
  });

  it("shipped not recorded but damaged > 0: the item exists with short 0", () => {
    expect(claims([receipt({}, { shippedQty: undefined, damagedQty: 2 })])[0].title).toContain("short 0 / damaged 2");
  });

  it("over-delivered (received more than shipped) is not short", () => {
    expect(claims([receipt({}, { qty: 110, shippedQty: 100, damagedQty: 0 })])).toEqual([]);
  });

  it("an explicit claim 'none' behaves like no claim; any other claim hides it", () => {
    expect(claims([receipt({ claim: "none" })])).toHaveLength(1);
    for (const claim of ["claimed", "settled", "written-off"] as const) expect(claims([receipt({ claim })]), claim).toEqual([]);
  });

  it("one item per receipt, summed over its lines", () => {
    const r = receipt({ lines: [...receipt().lines, { ...receipt().lines[0], poLineId: "l2", qty: 5, shippedQty: 8, damagedQty: 1 }] });
    const items = claims([r, receipt({ id: "rcp-10", number: "GRN-000010" })]);
    expect(items.map((i) => i.id).sort()).toEqual(["receipt-rcp-10-claim", "receipt-rcp-9-claim"]);
    expect(items.find((i) => i.id === "receipt-rcp-9-claim")!.title).toContain("short 8 / damaged 5");
  });
});

describe("edge: the seeded GRN-000018 on Today", () => {
  const today = (id: string) => {
    localStorage.setItem(SESSION_KEY, id);
    return render(<TodayScreen />, { wrapper: AppProviders });
  };
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 14, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("finance sees the claim; the warehouse that posted it does not", async () => {
    const view = today("usr-farah");
    expect((await screen.findAllByText("Receipt GRN-000018 short 2 / damaged 1: claim from the carrier")).length).toBeGreaterThan(0);
    view.unmount();
    today("usr-rajesh");
    await screen.findAllByText(/to go$|Nothing needs you right now\./);
    expect(screen.queryByText(/Receipt GRN-000018 short/)).toBeNull();
  });

  it("once the claim is recorded the item is gone", async () => {
    await receiptRepo.update("rcp-000018", { claim: "claimed" });
    today("usr-farah");
    await screen.findAllByText(/to go$|Nothing needs you right now\./);
    expect(screen.queryByText(/Receipt GRN-000018 short/)).toBeNull();
  });
});
