// E7.5: Money posts conversions, stock value carries their cost.
import { conversionCostEvents } from "@enzi/domain/finance/post-conversion";
import { dayOf } from "@enzi/domain/finance/post-stock";
import type { Movement } from "@enzi/domain/stock/ledger";
import { screen, waitFor } from "@testing-library/react";
import { createElement } from "react";

import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { recordHref } from "@/src/shell/links";
import { WipPage } from "../making/wip/wip-page";
import { ConversionDetail } from "../stock/conversions/conversion-detail";
import { conversionRepo } from "../stock/conversions/data";
import { journalRepo } from "./data";
import { costEvents, valuation, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, postDrafts, sourceHref, type PostingData } from "./posting";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));

beforeEach(() => localStorage.clear());

const AT = "2026-12-19T20:00:00.000Z";
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const CTX = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT } as never;
const store = (skuId = BONE) =>
  conversionRepo.create({ number: "CNV-000001", locationId: "loc-bhiwandi", from: { skuId, qty: 2 }, outputs: [{ skuId: EMBER, qty: 2 }], extraCost: 50, note: "", by: "Farah Khan", at: AT });
const mine = (data: PostingData) => pendingPostings(data).drafts.filter((d) => d.source.type === "stock-conversion");
const postConversions = async () => postDrafts({ drafts: mine(await loadPostingData()), exceptions: [] }, CTX);

describe("E7.5 conversion posting", () => {
  it("lists the R7 journal on the local day, then drops it once posted and the detail links it", async () => {
    const conv = await store();
    const [d, ...rest] = mine(await loadPostingData());
    expect(rest).toEqual([]);
    expect(d).toMatchObject({ memo: "Conversion CNV-000001", companyId: "co-in", date: dayOf(AT) });
    expect(d!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1300", 169000, 0], ["1300", 0, 164000], ["1330", 0, 5000]]);

    expect((await postConversions()).posted).toBe(1);
    expect(mine(await loadPostingData())).toEqual([]);
    const number = (await journalRepo.list({ pageSize: 100 })).items[0]!.number;
    renderAs(createElement(ConversionDetail, { id: conv.id }), "usr-farah");
    expect(await screen.findByRole("link", { name: number })).toHaveAttribute("href", recordHref("journals", number));
  });

  it("shows a conversion with no input cost as an exception that links to it", async () => {
    const conv = await store("sku-no-style-bone-m");
    const e = pendingPostings(await loadPostingData()).exceptions.filter((x) => x.sourceType === "stock-conversion");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ label: "Conversion CNV-000001", reason: `Conversion CNV-000001: No cost for sku-no-style-bone-m on ${dayOf(AT)}` });
    expect(e[0]!.href).toBe(sourceHref("stock-conversion", conv.id));
    expect(e[0]!.href).toBe(`/stock/conversions/view?id=${conv.id}`);
  });

  it("stock value carries the same event that posting uses and moves by the extra cost only", async () => {
    await store();
    const data = await loadPostingData();
    const seed = data.movements.find((m) => m.ownerId === "co-in" && m.state === "ready")!;
    const move = (id: string, skuId: string, qty: number): Movement => ({ ...seed, id, skuId, qty });
    const inputs = { ...data, landedCosts: [], movements: [move("m1", BONE, 2)] } as unknown as ValuationInputs;
    const after: ValuationInputs = { ...inputs, movements: [...inputs.movements, move("m2", BONE, -2), move("m3", EMBER, 2)] };
    const value = (i: ValuationInputs) => {
      const v = valuation(i, "co-in", "2026-12-31");
      if (!v.ok) throw new Error(v.error);
      return v.patch;
    };
    const without = value({ ...inputs, conversions: [] });
    const withIt = value(after);
    expect(withIt.costs[EMBER]!.avgMinor).toBe(84500);
    expect(withIt.totalMinor - without.totalMinor).toBe(5000);
    expect(costEvents(after).events.filter((e) => e.kind === "transferIn")).toEqual(conversionCostEvents(data.conversions!, costEvents(inputs).events.filter((e) => !("conversion" in e)), data.styles));
  });

  it("a bundle sale posts COGS for its children under the one COGS source", async () => {
    const data = await loadPostingData();
    const sale = data.movements.find((m) => m.kind === "sale" && m.refType === "pos-sale")!;
    const child = (skuId: string): Movement => ({ ...sale, id: `mv-b-${skuId}`, skuId, refId: "sale-bundle", qty: -1, at: "2026-12-19T10:00:00+05:30" });
    const p = pendingPostings({ ...data, movements: [child(BONE), child(EMBER)] });
    const cogs = p.drafts.filter((d) => d.source.id === "sale-bundle");
    expect(cogs.map((d) => [d.source.type, d.memo])).toEqual([["cogs", "COGS sale-bundle"]]);
    expect(cogs[0]!.lines[0]!.debit).toBe(164000);
  });

  it("the WIP view shows posted extra cost as its own source, not as a difference", async () => {
    await store();
    await postConversions();
    renderAs(createElement(WipPage), "usr-farah");
    const label = await screen.findByText("Conversions (extra cost)");
    await waitFor(() => expect(label.nextElementSibling).toHaveTextContent("50.00"));
    expect(screen.queryByText("The books differ until Money posts new events.")).not.toBeInTheDocument();
  });
});
