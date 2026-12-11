// S4.3.4 edges: /m/count, a blind count on the handheld (scan a bin, then pieces; save through saveCounted).
import { variance, countLineKey, type CountLine } from "@enzi/domain/stock/count";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import CountPage from "@/app/(handheld)/m/count/page";
import HandheldLayout from "@/app/(handheld)/m/layout";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import locations from "@/src/data/seed/locations.json";
import { readUsers, saveUsers } from "@/src/data/users";
import { CountDetail } from "../../stock/counts/count-detail";
import { countRepo, planCount, saveCounted, startCount, submitCount } from "../../stock/counts/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { CountSheet } from "./count";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/m/count",
  useSearchParams: () => new URLSearchParams(),
}));

const FOUNDER = "usr-sujith";
const WAREHOUSE = "usr-rajesh";
const STORE = "usr-priya"; // Bandra
const BHIWANDI = "loc-bhiwandi";
const bins = (locations.find((l) => l.id === BHIWANDI) as { bins: { code: string; zone: string }[] }).bins;

// Frozen Bhiwandi lines in zone A (from the seed ledger):
// A-01-01: jogger charcoal L (15), jogger charcoal M (12) · A-01-02: jogger charcoal M (5) · A-02-01: pace tee bone M (10).
const JOG_L = "sku-flex-jogger-charcoal-l";
const JOG_L_CODE = "ENZ-SS27-FLEX-JOGGER-CHARCOAL-L";
const JOG_M = "sku-flex-jogger-charcoal-m";
const TEE_CHARCOAL_M = "sku-pace-tee-charcoal-m"; // not on the zone A lines: a surplus there
const TEE_CHARCOAL_M_CODE = "ENZ-SS27-PACE-TEE-CHARCOAL-M";

/** The tests own the stock: the seed ledger is emptied and replaced by this, so seed changes (putaway, transfers) do not move it. */
const OWN_STOCK = [
  { binId: "A-01-01", skuId: "sku-flex-jogger-charcoal-l", qty: 15 },
  { binId: "A-01-01", skuId: "sku-flex-jogger-charcoal-m", qty: 12 },
  { binId: "A-01-02", skuId: "sku-flex-jogger-charcoal-m", qty: 5 },
  { binId: "A-02-01", skuId: "sku-pace-tee-bone-m", qty: 10 },
  { binId: "B-01-01", skuId: "sku-pace-tee-ember-m", qty: 9 },
  { skuId: "sku-flex-jogger-charcoal-l", qty: 8 },
  { skuId: "sku-flex-jogger-sage-m", qty: 6 },
].map((r) => ({ ...r, locationId: "loc-bhiwandi" }));
const OWN_STORE_STOCK = [
  { skuId: "sku-pace-tee-charcoal-m", qty: 4 },
  { skuId: "sku-flex-jogger-charcoal-l", qty: 3 },
].map((r) => ({ ...r, locationId: "loc-store-bandra" }));

beforeEach(async () => {
  resetAll();
  localStorage.clear();
  replace.mockClear();
  localStorage.setItem("enzi:v1:stock-movements", "[]");
  const at = new Date(Date.now() - 120_000).toISOString();
  await ledgerRepo.append([...OWN_STOCK, ...OWN_STORE_STOCK].map((r) => ({ at, state: "ready", ownerId: "co-in", kind: "opening", by: "t", ...r })) as never);
});

const as = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const scan = (code: string) => {
  const input = screen.getByLabelText("Scan a bin or an item");
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: "Enter" });
};
const open = async (number: string) => fireEvent.click(await screen.findByRole("button", { name: new RegExp(number) }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save counted" }));
const saved = async () => expect(await screen.findByRole("status")).toHaveTextContent("Saved");
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));
/** Counted numbers shown for the current bin, in order. */
const shown = () => screen.queryAllByRole("listitem").map((li) => li.querySelector(".font-mono")?.textContent);
const clean = () => {
  expect(document.body.textContent).not.toMatch(/undefined|NaN|null/);
};

const plan = (scope: { zones?: string[]; bins?: string[] }, locationId = BHIWANDI) =>
  planCount({ type: "section", locationId, zones: scope.zones ?? [], bins: scope.bins ?? [], dueDate: "2026-12-12", counterId: WAREHOUSE, createdBy: FOUNDER });
const startZoneA = async () => {
  const c = await plan({ zones: ["A"] });
  return startCount(c.id, bins);
};
const openZoneA = async () => {
  const c = await startZoneA();
  as(WAREHOUSE, <CountSheet />);
  await open(c.number);
  await screen.findByLabelText("Scan a bin or an item");
  return c;
};
const linesOf = async (id: string) => (await countRepo.get(id))!.lines;
const line = (ls: CountLine[], skuId: string, binId?: string) => ls.find((l) => l.skuId === skuId && l.binId === binId);

describe("/m/count: access (AC: canCountAt; roles)", () => {
  it.each([
    ["sourcing", "usr-aditi"],
    ["designer", "usr-kabir"],
    ["qc", "usr-meera"],
    ["finance", "usr-farah"],
    ["support", "usr-neha"],
    ["auditor", "usr-anil"],
  ])("%s has no stock.count: refused, no count listed even when one is in progress", async (_, id) => {
    await startZoneA();
    await startCount("cnt-seed-1", []);
    as(id, <CountSheet />);
    expect(await screen.findByText("You can't count stock.")).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole("button", { name: /CNT-/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Scan a bin or an item")).not.toBeInTheDocument();
  });

  it("signed out: the /m layout renders nothing of the count page and goes to /sign-in", async () => {
    await startCount("cnt-seed-1", []);
    const { container } = render(
      <HandheldLayout>
        <CountPage />
      </HandheldLayout>,
    );
    await settle();
    expect(container.textContent).not.toMatch(/Count stock|CNT-/);
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("an inactive store user sees nothing and goes to /sign-in", async () => {
    await startCount("cnt-seed-1", []);
    saveUsers(readUsers().map((u) => (u.id === STORE ? ({ ...u, status: "inactive" } as typeof u) : u)));
    localStorage.setItem(SESSION_KEY, STORE);
    const { container } = render(
      <HandheldLayout>
        <CountPage />
      </HandheldLayout>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(container.textContent).not.toMatch(/Count stock|CNT-/);
  });

  it("a store user sees only their own store's count; the warehouse sees every place", async () => {
    await startCount("cnt-seed-1", []); // Bandra, CNT-000001
    const khan = await plan({}, "loc-store-khan");
    await startCount(khan.id, []);
    const zone = await startZoneA();
    const { unmount } = as(STORE, <CountSheet />);
    expect(await screen.findByRole("button", { name: /CNT-000001/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(khan.number) })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(zone.number) })).not.toBeInTheDocument();
    unmount();
    as(WAREHOUSE, <CountSheet />);
    for (const n of ["CNT-000001", khan.number, zone.number]) expect(await screen.findByRole("button", { name: new RegExp(n) })).toBeInTheDocument();
  });

  it("submitted, approved and planned counts are not listed: nothing to count says so", async () => {
    as(WAREHOUSE, <CountSheet />);
    expect(await screen.findByText("No count is waiting for you.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /CNT-/ })).not.toBeInTheDocument();
    clean();
  });
});

describe("/m/count: blind (AC: expected is never rendered)", () => {
  it("no expected quantity anywhere in the DOM, attributes and titles included, before and after scanning", async () => {
    const c = await openZoneA();
    const expectedOf = c.lines.map((l) => String(l.expected));
    const leaks = () => {
      const html = document.body.innerHTML;
      expect(html).not.toMatch(/expected/i);
      // Attributes a person or a screen reader can read (SVG path data and class names are not content).
      const readable = /^(title|alt|placeholder|value|aria-.*|data-.*)$/;
      for (const el of Array.from(document.body.querySelectorAll("*"))) {
        for (const a of Array.from(el.attributes).filter((x) => readable.test(x.name))) {
          expect(a.name).not.toMatch(/expected/i);
          for (const n of expectedOf) expect(a.value.split(/[^0-9]+/)).not.toContain(n);
        }
      }
      const texts: string[] = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) texts.push(walk.currentNode.textContent ?? "");
      for (const t of texts) for (const n of expectedOf) expect(t.trim().split(/[^0-9]+/)).not.toContain(n);
    };
    leaks();
    scan("A-01-01");
    await screen.findByText("Bin A-01-01");
    leaks();
    scan(JOG_L_CODE);
    expect(shown()).toEqual(["1"]);
    leaks();
    save();
    await saved();
    // Unscanned jogger M in the visited bin now shows 0, never its expected 12.
    expect(shown().sort()).toEqual(["0", "1"]);
    leaks();
    clean();
  });
});

describe("/m/count: scanning", () => {
  it("bin and SKU codes ignore surrounding whitespace and case", async () => {
    await openZoneA();
    scan("  a-01-01  ");
    expect(await screen.findByText("Bin A-01-01")).toBeInTheDocument();
    scan(`  ${JOG_L_CODE.toLowerCase()} `);
    expect(shown()).toEqual(["1"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a SKU code and a SKU id count the same line", async () => {
    await openZoneA();
    scan("A-01-01");
    scan(JOG_L_CODE);
    scan(JOG_L);
    scan(JOG_L.toUpperCase());
    expect(shown()).toEqual(["3"]);
  });

  it("scanning the same bin twice keeps what was counted there", async () => {
    await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    scan(JOG_L);
    scan("A-01-01");
    expect(screen.getByText("Bin A-01-01")).toBeInTheDocument();
    expect(shown()).toEqual(["2"]);
  });

  it("counts are kept per bin when switching bins and coming back", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_M);
    scan(JOG_M);
    scan("A-01-02");
    expect(await screen.findByText("Bin A-01-02")).toBeInTheDocument();
    expect(shown()).toEqual([]);
    scan(JOG_M);
    expect(shown()).toEqual(["1"]);
    scan("A-01-01");
    expect(shown()).toEqual(["2"]);
    save();
    await saved();
    const ls = await linesOf(c.id);
    expect(line(ls, JOG_M, "A-01-01")?.counted).toBe(2);
    expect(line(ls, JOG_M, "A-01-02")?.counted).toBe(1);
  });

  it("a SKU before any bin at a binned place: 'Scan a bin first', nothing counted", async () => {
    const c = await openZoneA();
    scan(JOG_L);
    expect(await screen.findByRole("alert")).toHaveTextContent("Scan a bin first");
    expect(screen.getByText("No bin chosen yet")).toBeInTheDocument();
    expect(shown()).toEqual([]);
    save();
    await saved();
    expect(await linesOf(c.id)).toEqual(c.lines);
  });

  it.each([
    ["a carton code", "TR-000123-C1"],
    ["a shipment code", "SHP-000045"],
    ["nonsense", "%%%"],
  ])("%s gives 'Unknown code' and does not change the bin or the counts", async (_, code) => {
    await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    scan(code);
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown code");
    expect(screen.getByText("Bin A-01-01")).toBeInTheDocument();
    expect(shown()).toEqual(["1"]);
    clean();
  });

  it("a blank scan is ignored", async () => {
    await openZoneA();
    scan("   ");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("No bin chosen yet")).toBeInTheDocument();
  });

  it("- stops at 0 and never goes below; the saved count is 0", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    const minus = screen.getAllByRole("button", { name: /^One fewer / })[0]!;
    fireEvent.click(minus);
    fireEvent.click(minus);
    fireEvent.click(minus);
    expect(shown()).toEqual(["0"]);
    save();
    await saved();
    expect(line(await linesOf(c.id), JOG_L, "A-01-01")?.counted).toBe(0);
  });

  it("+ adds one to the line it belongs to", async () => {
    await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    fireEvent.click(screen.getByRole("button", { name: /^One more Flex Jogger · Charcoal · L$/ }));
    expect(shown()).toEqual(["2"]);
  });
});

describe("/m/count: scope (AC: only the count's bins)", () => {
  it("a zone-scoped count refuses bins of other zones and keeps the current bin", async () => {
    await openZoneA();
    scan("A-02-01");
    expect(await screen.findByText("Bin A-02-01")).toBeInTheDocument();
    for (const other of ["B-01-01", "r-01-04"]) {
      scan(other);
      expect(await screen.findByRole("alert")).toHaveTextContent("That bin is not part of this count");
      expect(screen.getByText("Bin A-02-01")).toBeInTheDocument();
    }
  });

  it("a bin-scoped count refuses a neighbouring bin in the same zone", async () => {
    const c = await plan({ bins: ["A-01-02"] });
    await startCount(c.id, bins);
    as(WAREHOUSE, <CountSheet />);
    await open(c.number);
    scan("A-01-01");
    expect(await screen.findByRole("alert")).toHaveTextContent("That bin is not part of this count");
    scan("A-01-02");
    expect(await screen.findByText("Bin A-01-02")).toBeInTheDocument();
  });

  it("a bin of another place is not accepted as a bin of this count", async () => {
    await openZoneA();
    scan("BANDRA-01"); // no such bin at Bhiwandi
    expect(await screen.findByRole("alert")).toHaveTextContent(/Unknown code|That bin is not part of this count/);
    expect(screen.getByText("No bin chosen yet")).toBeInTheDocument();
  });

  it("a zone-scoped count does not take loose (no-bin) pieces, which are outside its scope", async () => {
    const c = await openZoneA();
    const loose = screen.queryByRole("button", { name: "Count loose pieces (no bin)" });
    if (loose) {
      fireEvent.click(loose);
      scan(JOG_L);
    }
    save();
    await saved().catch(() => undefined);
    const ls = await linesOf(c.id);
    expect(ls.filter((l) => l.binId === undefined)).toEqual([]);
  });

  it("a whole-place count at a binned place: the loose button makes the loose heap the bin", async () => {
    const c = await plan({});
    const started = await startCount(c.id, bins);
    as(WAREHOUSE, <CountSheet />);
    await open(c.number);
    fireEvent.click(await screen.findByRole("button", { name: "Count loose pieces (no bin)" }));
    expect(screen.getByText("No bin")).toBeInTheDocument();
    scan(JOG_L);
    save();
    await saved();
    const ls = await linesOf(c.id);
    expect(line(ls, JOG_L, undefined)?.counted).toBe(1);
    // Loose was visited: other loose lines are 0; binned lines were never visited and stay uncounted.
    expect(ls.filter((l) => !l.binId).every((l) => l.counted !== undefined)).toBe(true);
    expect(ls.filter((l) => l.binId).every((l) => l.counted === undefined)).toBe(true);
    expect(ls).toHaveLength(started.lines.length);
  });

  it("a store has no bins: no loose button, the loose heap is the bin, SKUs count straight away", async () => {
    await startCount("cnt-seed-1", []);
    as(STORE, <CountSheet />);
    await open("CNT-000001");
    expect(await screen.findByText("No bin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Count loose pieces (no bin)" })).not.toBeInTheDocument();
    scan(TEE_CHARCOAL_M_CODE);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(shown()).toEqual(["1"]);
  });
});

describe("/m/count: saving (AC: saveCounted via useCountAction, guarded)", () => {
  it("a triple click writes once", async () => {
    await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    const update = vi.spyOn(countRepo, "update");
    save();
    save();
    save();
    await saved();
    await settle();
    expect(update).toHaveBeenCalledTimes(1);
    update.mockRestore();
  });

  it("saving with nothing scanned and no bin chosen leaves every line uncounted (recorded)", async () => {
    const c = await openZoneA();
    save();
    await saved();
    const after = (await countRepo.get(c.id))!;
    expect(after.status).toBe("counting");
    expect(after.lines).toEqual(c.lines);
    clean();
  });

  it("saving with nothing scanned at a store changes nothing (the loose heap is not visited until a piece is counted)", async () => {
    const started = await startCount("cnt-seed-1", []);
    as(STORE, <CountSheet />);
    await open("CNT-000001");
    await screen.findByText("No bin");
    save();
    await saved();
    const ls = await linesOf("cnt-seed-1");
    expect(ls).toEqual(started.lines);
    expect(ls.every((l) => l.counted === undefined)).toBe(true);
  });

  it("a stale save: the desktop's counts in bin X saved after the handheld opened survive the handheld's save of bin Y", async () => {
    // Own data: ready stock in two zone-A bins, so the test cannot pass on an empty bin.
    const at = new Date(Date.now() - 60_000).toISOString();
    const X = "A-02-05";
    const Y = "A-02-06";
    await ledgerRepo.append([
      { at, skuId: JOG_L, locationId: BHIWANDI, binId: X, state: "ready", ownerId: "co-in", qty: 7, kind: "opening", by: "t" },
      { at, skuId: JOG_M, locationId: BHIWANDI, binId: X, state: "ready", ownerId: "co-in", qty: 4, kind: "opening", by: "t" },
      { at, skuId: JOG_L, locationId: BHIWANDI, binId: Y, state: "ready", ownerId: "co-in", qty: 3, kind: "opening", by: "t" },
    ] as never);
    const c = await plan({ bins: [X, Y] });
    const started = await startCount(c.id, bins);
    expect(started.lines.filter((l) => l.binId === X)).toHaveLength(2);
    expect(started.lines.filter((l) => l.binId === Y)).toHaveLength(1);
    as(WAREHOUSE, <CountSheet />);
    await open(c.number);
    await screen.findByLabelText("Scan a bin or an item");
    // The desktop fills in bin X while the handheld is open.
    await saveCounted(c.id, started.lines.map((l) => (l.binId === X ? { ...l, counted: l.skuId === JOG_L ? 6 : 4 } : l)));
    scan(Y);
    scan(JOG_L);
    scan(JOG_L);
    save();
    await saved();
    const ls = await linesOf(c.id);
    expect(ls).toHaveLength(3);
    expect(line(ls, JOG_L, X)?.counted).toBe(6);
    expect(line(ls, JOG_M, X)?.counted).toBe(4);
    expect(line(ls, JOG_L, Y)?.counted).toBe(2);
    // A second handheld save still leaves bin X alone.
    scan(JOG_L);
    save();
    await waitFor(async () => expect(line(await linesOf(c.id), JOG_L, Y)?.counted).toBe(3));
    expect(line(await linesOf(c.id), JOG_L, X)?.counted).toBe(6);
  });

  it("refused after the count was submitted elsewhere; nothing is written", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    await submitCount(c.id, c.lines.map((l) => ({ ...l, counted: l.expected })));
    const before = (await countRepo.get(c.id))!;
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Only a count in progress can be filled in.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(await countRepo.get(c.id)).toEqual(before);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save counted" })).toBeEnabled());
  });

  it("a second save in the same session updates the lines, with no duplicate lines", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    scan(TEE_CHARCOAL_M);
    save();
    await saved();
    scan(JOG_L);
    scan(TEE_CHARCOAL_M_CODE);
    save();
    await waitFor(async () => expect(line(await linesOf(c.id), JOG_L, "A-01-01")?.counted).toBe(2));
    const ls = await linesOf(c.id);
    expect(ls).toHaveLength(c.lines.length + 1);
    expect(new Set(ls.map(countLineKey)).size).toBe(ls.length);
    expect(line(ls, TEE_CHARCOAL_M, "A-01-01")?.counted).toBe(2);
  });

  it("a surplus SKU is saved as a new line in the current bin with expected 0", async () => {
    const c = await openZoneA();
    scan("A-02-01");
    scan(TEE_CHARCOAL_M_CODE);
    scan(TEE_CHARCOAL_M_CODE);
    save();
    await saved();
    const ls = await linesOf(c.id);
    expect(line(ls, TEE_CHARCOAL_M, "A-02-01")).toEqual({ skuId: TEE_CHARCOAL_M, binId: "A-02-01", state: "ready", ownerId: "co-in", expected: 0, counted: 2 });
    expect(line(ls, "sku-pace-tee-bone-m", "A-02-01")?.counted).toBe(0);
  });

  it("the desktop count then shows the variance per line", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    scan(TEE_CHARCOAL_M);
    save();
    await saved();
    const ls = await linesOf(c.id);
    expect(variance(line(ls, JOG_L, "A-01-01")!)).toBe(-14);
    expect(variance(line(ls, JOG_M, "A-01-01")!)).toBe(-12);
    expect(variance(line(ls, JOG_M, "A-01-02")!)).toBeUndefined();
    expect(variance(line(ls, TEE_CHARCOAL_M, "A-01-01")!)).toBe(1);
    document.body.innerHTML = "";
    // While counting, the desktop sheet is blind too: it shows the handheld's counted values to carry on with.
    as(FOUNDER, <CountDetail id={c.id} />);
    expect(await screen.findByLabelText("Counted Flex Jogger · Charcoal · L")).toHaveValue(1);
    expect(screen.getByLabelText("Counted Pace Tee · Charcoal · M")).toHaveValue(1);
    document.body.innerHTML = "";
    // Finish the never-visited bin and submit: the review table shows the variances.
    await submitCount(c.id, ls.map((l) => (l.counted === undefined ? { ...l, counted: l.expected } : l)));
    as(FOUNDER, <CountDetail id={c.id} />);
    const table = await screen.findByRole("table", { name: /5 lines/ });
    const rows = within(table).getAllByRole("row").slice(1).map((r) => r.textContent ?? "");
    expect(rows.some((t) => /A-01-01\s*15\s*1\s*-14/.test(t))).toBe(true);
    expect(rows.some((t) => /A-01-01\s*12\s*0\s*-12/.test(t))).toBe(true);
    expect(rows.some((t) => /(Pace Tee · Charcoal · M|sku-pace-tee-charcoal-m)\s*A-01-01\s*0\s*1\s*\+1/.test(t))).toBe(true);
    expect(screen.getByText("27 pieces")).toBeInTheDocument();
  });

  it("Back returns to the list without saving", async () => {
    const c = await openZoneA();
    scan("A-01-01");
    scan(JOG_L);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: new RegExp(c.number) })).toBeInTheDocument();
    expect(await linesOf(c.id)).toEqual(c.lines);
  });
});
