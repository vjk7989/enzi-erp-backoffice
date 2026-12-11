// S2.2.1 edges: the SKU page /stock/sku/view?id= (benchmark P1-5 "Why N and not M", history filters, access).
import { render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seedMovements from "@/src/data/seed/stock/movements.json";
import users from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";
import { areaForPath } from "@/src/shell/nav";
import SkuPage from "@/app/(console)/stock/sku/view/page";
import StockPage from "@/app/(console)/stock/page";
import { SkuDetail } from "./sku-detail";

let search = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => "/stock/sku/view"),
}));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const ID = "sku-pace-tee-ember-xs";
const KEY = "enzi:v1:stock-movements";
const STAMP = "2026-01-01T00:00:00.000Z";

type Raw = Record<string, unknown>;
let n = 0;
const raw = (over: Raw): Raw => ({
  id: `mv-edge-${++n}`, at: "2026-12-10T09:00:00.000Z", skuId: "sku-pulse-tank-bone-s", locationId: "loc-store-khan", state: "ready",
  ownerId: "co-in", qty: 1, kind: "opening", by: "tester", createdAt: STAMP, updatedAt: STAMP, ...over,
});
/** Writes the seed plus extra movements straight into storage (lets us plant bad data the repository would refuse). */
const plant = (...extra: Raw[]) =>
  localStorage.setItem(KEY, JSON.stringify([...(seedMovements as Raw[]).map((m) => ({ ...m, createdAt: STAMP, updatedAt: STAMP })), ...extra]));

beforeEach(() => {
  resetAll();
  search = "";
  n = 0;
});

const why = (sellable: number, onHand: number) => screen.findByRole("heading", { name: new RegExp(`Why ${sellable} and not ${onHand}$`) });
const placeRow = (name: RegExp | string) => screen.getByRole("rowheader", { name }).closest("tr")!;
const cells = (row: HTMLElement) => within(row).getAllByRole("cell");
const history = () => screen.getByRole("table", { name: /movements, newest first/ });
const historyRefs = () =>
  within(history())
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[7]?.textContent ?? "");
const href = (q: Record<string, string>) => `/stock/sku/view?${new URLSearchParams(q).toString()}`;

describe("the Why card (seed Pace Tee Ember XS: Console p3 figures)", () => {
  it("columns are Place, the 7 states in order, Online buffer, Sellable", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    const table = screen.getByRole("table", { name: "Pieces per place and state" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Place", "Ready", "Reserved", "Held", "Awaiting inspection", "Rejected", "Rework", "On the way", "Online buffer", "Sellable",
    ]);
  });

  it("Hyderabad has no row (no stock there), the factory is labelled not a selling place with buffer 0 and sellable 0", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    expect(screen.queryByRole("rowheader", { name: /Hyderabad/ })).toBeNull();
    const kavya = placeRow(/Kavya Apparels Tiruppur/);
    expect(within(kavya).getByRole("rowheader")).toHaveTextContent("(not a selling place)");
    const c = cells(kavya);
    expect(c[0]).toHaveTextContent("20");
    expect(within(c[0]).getByRole("link")).toHaveAttribute("href", href({ id: ID, place: "loc-kavya", state: "ready" }));
    expect(c[7]).toHaveTextContent("0");
    expect(c[8]).toHaveTextContent("0");
    expect(within(c[8]).queryByRole("link")).toBeNull();
  });

  it("selling places are not labelled 'not a selling place'", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    for (const name of [/Bhiwandi/, /Bandra/, /Khan Market/, /Indiranagar/]) expect(within(placeRow(name)).getByRole("rowheader")).not.toHaveTextContent("not a selling place");
  });

  it("every non-zero state count links to ?id=&place=&state=, zeros are plain text", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    const c = cells(placeRow(/Bhiwandi/));
    expect(within(c[0]).getByRole("link", { name: "6" })).toHaveAttribute("href", href({ id: ID, place: "loc-bhiwandi", state: "ready" }));
    expect(within(c[3]).getByRole("link", { name: "20" })).toHaveAttribute("href", href({ id: ID, place: "loc-bhiwandi", state: "awaiting-inspection" }));
    expect(within(c[6]).getByRole("link", { name: "30" })).toHaveAttribute("href", href({ id: ID, place: "loc-bhiwandi", state: "on-the-way" }));
    for (const i of [1, 2, 4, 5]) {
      expect(c[i]).toHaveTextContent(/^0$/);
      expect(within(c[i]).queryByRole("link")).toBeNull();
    }
  });

  it("the sellable cell links to ready at that place", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    expect(within(cells(placeRow(/Bhiwandi/))[8]).getByRole("link", { name: "4" })).toHaveAttribute("href", href({ id: ID, place: "loc-bhiwandi", state: "ready" }));
  });

  it("the non-zero Online buffer cell links to ready at that place (accepted spec: 'The buffer and sellable cells link to ready')", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    const buffer = cells(placeRow(/Bhiwandi/))[7];
    expect(buffer).toHaveTextContent("2");
    expect(within(buffer).getByRole("link", { name: "2" })).toHaveAttribute("href", href({ id: ID, place: "loc-bhiwandi", state: "ready" }));
  });

  it("buffer edge in the seed: Bandra ready 3 → buffer 2 sellable 1; Khan ready 2 → 2/0; Indiranagar ready 1 → 1/0", async () => {
    ui(<SkuDetail id={ID} />);
    await why(5, 82);
    const read = (name: RegExp) => cells(placeRow(name)).map((c) => c.textContent);
    expect([read(/Bandra/)[0], read(/Bandra/)[7], read(/Bandra/)[8]]).toEqual(["3", "2", "1"]);
    expect([read(/Khan Market/)[0], read(/Khan Market/)[7], read(/Khan Market/)[8]]).toEqual(["2", "2", "0"]);
    expect([read(/Indiranagar/)[0], read(/Indiranagar/)[7], read(/Indiranagar/)[8]]).toEqual(["1", "1", "0"]);
  });
});

describe("the Why card with planted stock", () => {
  it("only on-the-way stock: Why 0 and not 30, sellable not a link", async () => {
    plant(raw({ state: "on-the-way", qty: 30, kind: "transfer-in" }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(0, 30);
    const c = cells(placeRow(/Khan Market/));
    expect(within(c[6]).getByRole("link", { name: "30" })).toBeInTheDocument();
    expect(c[7]).toHaveTextContent("0");
    expect(within(c[8]).queryByRole("link")).toBeNull();
  });

  it.each([
    ["held", 2],
    ["rejected", 4],
  ])("only %s stock: Why 0 and not the count", async (state, col) => {
    plant(raw({ state, qty: 7 }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(0, 7);
    expect(within(cells(placeRow(/Khan Market/))[col]).getByRole("link", { name: "7" })).toHaveAttribute(
      "href",
      href({ id: "sku-pulse-tank-bone-s", place: "loc-store-khan", state }),
    );
  });

  it.each([
    [0, null],
    [1, ["1", "1", "0"]],
    [2, ["2", "2", "0"]],
    [3, ["3", "2", "1"]],
  ] as const)("ready %i at a store → ready, buffer, sellable", async (ready, want) => {
    if (ready > 0) plant(raw({ qty: ready }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(Math.max(0, ready - 2), ready);
    if (want === null) expect(screen.queryByRole("rowheader", { name: /Khan Market/ })).toBeNull();
    else {
      const c = cells(placeRow(/Khan Market/)).map((x) => x.textContent);
      expect([c[0], c[7], c[8]]).toEqual(want);
    }
  });

  it("two owners at one store add up into one row", async () => {
    plant(raw({ qty: 1 }), raw({ qty: 2, ownerId: "co-sg" }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(1, 3);
    expect(screen.getAllByRole("rowheader", { name: /Khan Market/ })).toHaveLength(1);
  });

  it("reversals netting to 0: the place leaves the card, both movements stay in the history", async () => {
    plant(raw({ qty: 5, refType: "edge", refId: "in" }), raw({ qty: -5, kind: "reversal", refType: "edge", refId: "rev", at: "2026-12-10T10:00:00.000Z" }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(0, 0);
    expect(screen.queryByRole("rowheader", { name: /Khan Market/ })).toBeNull();
    await waitFor(() => expect(historyRefs()).toEqual(["edge rev", "edge in"]));
  });

  it("a negative history (bad data): the place shows −3 ready as a link, buffer 0, sellable 0; history shows -3", async () => {
    plant(raw({ qty: -3, kind: "adjustment", refType: "edge", refId: "neg" }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(0, -3);
    const c = cells(placeRow(/Khan Market/));
    expect(within(c[0]).getByRole("link", { name: "-3" })).toBeInTheDocument();
    expect(c[7]).toHaveTextContent("0");
    expect(c[8]).toHaveTextContent("0");
    await waitFor(() => expect(within(history()).getByText("-3")).toBeInTheDocument());
  });

  it("stock at a location of an unknown id is left out of the card but its history row shows the raw id", async () => {
    plant(raw({ locationId: "loc-ghost", qty: 4, refType: "edge", refId: "ghost" }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(0, 0);
    await waitFor(() => expect(within(history()).getByText("loc-ghost")).toBeInTheDocument());
  });

  it("stock with an unknown owner shows the raw owner id in the history", async () => {
    plant(raw({ ownerId: "co-ghost", qty: 4 }));
    ui(<SkuDetail id="sku-pulse-tank-bone-s" />);
    await why(2, 4);
    await waitFor(() => expect(within(history()).getByText("co-ghost")).toBeInTheDocument());
  });

  it("a SKU of a discontinued style still opens with its card", async () => {
    plant(raw({ skuId: "sku-classic-tee-bone-m", qty: 5 }));
    ui(<SkuDetail id="sku-classic-tee-bone-m" />);
    await why(3, 5);
    expect(screen.getByText("Bone · M")).toBeInTheDocument();
  });
});

describe("unknown, empty or awkward SKU ids", () => {
  it.each(["sku-nope-red-s", "SKU-PACE-TEE-EMBER-XS", ` ${ID} `, "sku-pace-tee-ember-xxxl", "a&b=c", "../../etc", "C:\\sku\\1", "बिल ✓"])(
    "%j gets the friendly not-found message",
    async (id) => {
      ui(<SkuDetail id={id} />);
      expect(await screen.findByText("We could not find this SKU.")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Back to stock" })).toHaveAttribute("href", "/stock");
    },
  );

  it.each(["", "id=", "id=%20%20", "x=1"])("the route with %j says no record was chosen", async (q) => {
    search = q;
    ui(<SkuPage />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to stock" })).toHaveAttribute("href", "/stock");
  });

  it("the route reads ?id= and renders the SKU page", async () => {
    search = `id=${ID}`;
    ui(<SkuPage />);
    expect(await why(5, 82)).toBeInTheDocument();
  });
});

describe("history: newest first and the place/state filters", () => {
  const S = "sku-pulse-tank-bone-s";
  const seedHistory = () =>
    plant(
      raw({ refType: "e", refId: "1-khan-ready", at: "2026-12-01T09:00:00.000Z", qty: 4 }),
      raw({ refType: "e", refId: "2-khan-held", at: "2026-12-02T09:00:00.000Z", state: "held", qty: 2 }),
      raw({ refType: "e", refId: "3-bandra-ready", at: "2026-12-03T09:00:00.000Z", locationId: "loc-store-bandra", qty: 3 }),
      raw({ refType: "e", refId: "4-bandra-held", at: "2026-12-04T09:00:00.000Z", locationId: "loc-store-bandra", state: "held", qty: 1 }),
      raw({ refType: "e", refId: "5-other-sku", at: "2026-12-05T09:00:00.000Z", skuId: "sku-pulse-tank-bone-m", qty: 9 }),
    );
  const refs = async (want: string[]) => waitFor(() => expect(historyRefs()).toEqual(want.map((r) => `e ${r}`)));

  it("no filter: newest first, only this SKU, no 'Showing' line", async () => {
    seedHistory();
    ui(<SkuDetail id={S} />);
    await refs(["4-bandra-held", "3-bandra-ready", "2-khan-held", "1-khan-ready"]);
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Show everything" })).toBeNull();
  });

  it("place only", async () => {
    seedHistory();
    search = "place=loc-store-khan";
    ui(<SkuDetail id={S} />);
    await refs(["2-khan-held", "1-khan-ready"]);
    expect(screen.getByText(/Showing Delhi Khan Market store, all states\./)).toBeInTheDocument();
  });

  it("state only", async () => {
    seedHistory();
    search = "state=held";
    ui(<SkuDetail id={S} />);
    await refs(["4-bandra-held", "2-khan-held"]);
    expect(screen.getByText(/Showing all places, held\./)).toBeInTheDocument();
  });

  it("place and state", async () => {
    seedHistory();
    search = "place=loc-store-bandra&state=ready";
    ui(<SkuDetail id={S} />);
    await refs(["3-bandra-ready"]);
    expect(screen.getByText(/Showing Mumbai Bandra store, ready\./)).toBeInTheDocument();
  });

  it("a hyphenated state (awaiting-inspection) is accepted and labelled in words", async () => {
    seedHistory();
    search = "state=awaiting-inspection";
    ui(<SkuDetail id={S} />);
    await waitFor(() => expect(screen.getByText(/Showing all places, awaiting inspection\./)).toBeInTheDocument());
    expect(screen.getByText("No movements match.")).toBeInTheDocument();
  });

  it.each(["state=bogus", "state=READY", "state=", "state=__proto__", "state=ready%20", "state=toString"])(
    "an invalid state (%s) is ignored: full history, no 'Showing' line",
    async (q) => {
      seedHistory();
      search = q;
      ui(<SkuDetail id={S} />);
      await refs(["4-bandra-held", "3-bandra-ready", "2-khan-held", "1-khan-ready"]);
      expect(screen.queryByText(/^Showing/)).toBeNull();
    },
  );

  it("an invalid state with a valid place keeps the place filter only", async () => {
    seedHistory();
    search = "place=loc-store-khan&state=nope";
    ui(<SkuDetail id={S} />);
    await refs(["2-khan-held", "1-khan-ready"]);
    expect(screen.getByText(/Showing Delhi Khan Market store, all states\./)).toBeInTheDocument();
  });

  it("an empty place is ignored", async () => {
    seedHistory();
    search = "place=";
    ui(<SkuDetail id={S} />);
    await refs(["4-bandra-held", "3-bandra-ready", "2-khan-held", "1-khan-ready"]);
  });

  it("an unknown place shows its raw id and an empty history", async () => {
    seedHistory();
    search = "place=loc-ghost&state=held";
    ui(<SkuDetail id={S} />);
    await waitFor(() => expect(screen.getByText(/Showing loc-ghost, held\./)).toBeInTheDocument());
    expect(screen.getByText("No movements match.")).toBeInTheDocument();
  });

  it("an awkward place id (spaces, ampersand) is matched exactly after decoding", async () => {
    plant(raw({ locationId: "loc a&b=c", refType: "e", refId: "odd" }), raw({ refType: "e", refId: "plain" }));
    search = new URLSearchParams({ place: "loc a&b=c" }).toString();
    ui(<SkuDetail id={S} />);
    await refs(["odd"]);
  });

  it("'Show everything' clears both filters: it links to the bare ?id=", async () => {
    seedHistory();
    search = "place=loc-store-khan&state=held";
    ui(<SkuDetail id={S} />);
    expect(await screen.findByRole("link", { name: "Show everything" })).toHaveAttribute("href", `/stock/sku/view?id=${S}`);
  });

  it("the card's links keep pointing at the unfiltered card (filters only narrow the history)", async () => {
    seedHistory();
    search = "place=loc-store-khan&state=held";
    ui(<SkuDetail id={S} />);
    await why(3, 10); // Khan 4 ready → 2, Bandra 3 ready → 1; held counts on hand
    expect(screen.getByRole("rowheader", { name: /Bandra/ })).toBeInTheDocument();
  });

  it("equal timestamps keep a stable order across renders (storage order, since createdAt ties too)", async () => {
    plant(...Array.from({ length: 6 }, (_, i) => raw({ refType: "e", refId: `tie-${i}` })));
    const first = ui(<SkuDetail id={S} />);
    await waitFor(() => expect(historyRefs()).toHaveLength(6));
    const a = historyRefs();
    first.unmount();
    ui(<SkuDetail id={S} />);
    await waitFor(() => expect(historyRefs()).toHaveLength(6));
    expect(historyRefs()).toEqual(a);
    expect(a).toEqual(Array.from({ length: 6 }, (_, i) => `e tie-${i}`)); // records the code: ties keep insertion order
  });

  it("a large history (300 movements): caption counts all, the first page is the newest, still ordered", async () => {
    plant(
      ...Array.from({ length: 300 }, (_, i) =>
        raw({ refType: "e", refId: `big-${String(i).padStart(3, "0")}`, at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString() }),
      ),
    );
    ui(<SkuDetail id={S} />);
    expect(await screen.findByRole("table", { name: "300 movements, newest first" })).toBeInTheDocument();
    const shown = historyRefs();
    expect(shown[0]).toBe("e big-299");
    expect(shown).toEqual([...shown].sort().reverse());
  });
});

describe("access: read-only, and refused without the stock area", () => {
  const as = (role: string) => {
    const u = users.find((x) => x.role === role)!;
    localStorage.setItem(SESSION_KEY, u.id);
  };
  const guarded = (path: string, node: ReactNode) => {
    vi.mocked(usePathname).mockReturnValue(path);
    return render(<AreaGuard>{node}</AreaGuard>, { wrapper: AppProviders });
  };

  it("/stock and /stock/sku/view map to the stock area", () => {
    expect(areaForPath("/stock")?.area).toBe("stock");
    expect(areaForPath("/stock/sku/view")?.area).toBe("stock");
  });

  it.each(["/stock", "/stock/sku/view"])("the designer is refused at %s", (path) => {
    as("designer");
    search = `id=${ID}`;
    guarded(path, path === "/stock" ? <StockPage /> : <SkuPage />);
    expect(screen.getByText("You don't have access to Stock.")).toBeInTheDocument();
  });

  it.each(["auditor", "finance", "founder", "qc", "sourcing", "store", "warehouse"])("%s sees the SKU page, with no edit controls", async (role) => {
    as(role);
    search = `id=${ID}`;
    guarded("/stock/sku/view", <SkuPage />);
    expect(await why(5, 82)).toBeInTheDocument();
    expect(screen.queryByText(/You don't have access/)).toBeNull();
    expect(screen.queryByRole("button", { name: /add|edit|adjust|delete|save|post|reverse/i })).toBeNull();
  });
});
