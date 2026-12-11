// S4.2.2 edges: bin storage rules on locations — max pieces + one style-colour per bin (location.manage),
// detail shows pieces vs max and flags breaches; old locations without rules load and save.
import type { Bin, Location } from "@enzi/domain";
import type { BalanceFilter, BalanceRow } from "@enzi/domain/stock/ledger";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { locationRepo } from "./data";
import { LocationDetail } from "./location-detail";
import { LocationForm } from "./location-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

// Balances are faked so each bin holds exactly what the case needs (the ledger's own checks are not under test here).
const fake = vi.hoisted(() => ({ rows: [] as BalanceRow[] }));
vi.mock("../ledger/data", async (orig) => ({
  ...(await orig<typeof import("../ledger/data")>()),
  useBalances: (filter: BalanceFilter = {}) => ({
    data: fake.rows.filter((r) => filter.locationId === undefined || r.locationId === filter.locationId),
  }),
}));

const LOC = "loc-bhiwandi";
const FOUNDER = "usr-sujith";
const READ_ONLY = "You can view this but not change it.";

const setup = async (userId: string, bins: Bin[] | null, rows: BalanceRow[] = []) => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  fake.rows = rows;
  if (bins) await locationRepo.update(LOC, { bins } as Partial<Location>);
  localStorage.setItem(SESSION_KEY, userId);
};
const show = (ui: ReactElement) => render(ui, { wrapper: AppProviders });
const stored = async () => (await locationRepo.get(LOC))!.bins ?? [];
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save location" }));
const saved = () => waitFor(() => expect(push).toHaveBeenCalledWith(`/stock/locations/view?id=${LOC}`));
const row = (code: string) => screen.getByText(code, { selector: "td" }).closest("tr")!;
const held = (binId: string, skuId: string, qty: number, state: BalanceRow["state"] = "ready"): BalanceRow => ({
  skuId,
  locationId: LOC,
  binId,
  state,
  ownerId: "co-in",
  qty,
  negative: false,
});
const OVER = /Over the limit by/;
const MIXED = "Holds more than one style and colour";

/* ---------- form: max-pieces input ---------- */

describe("Bin rules form: max pieces input", () => {
  const typeMax = async (value: string) => {
    await setup(FOUNDER, null);
    show(<LocationForm id={LOC} />);
    fireEvent.change(await screen.findByLabelText("Bin 1 max pieces"), { target: { value } });
  };

  it.each(["0", "-1", "1.5"])("refuses %s and keeps the stored bin unchanged", async (value) => {
    await typeMax(value);
    save();
    await waitFor(() => expect(screen.getByLabelText("Bin 1 max pieces")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect((await stored())[0].maxPieces).toBeUndefined();
  });

  it("refuses letters and never shows NaN in the input", async () => {
    await typeMax("abc");
    expect(screen.getByLabelText("Bin 1 max pieces")).not.toHaveValue("NaN");
    save();
    await waitFor(() => expect(screen.getByLabelText("Bin 1 max pieces")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  it("a lone minus sign while typing does not turn into NaN", async () => {
    await typeMax("-");
    expect(screen.getByLabelText("Bin 1 max pieces")).not.toHaveValue("NaN");
  });

  it("spaces only means no limit and saves", async () => {
    await typeMax("   ");
    expect(screen.getByLabelText("Bin 1 max pieces")).toHaveValue("");
    save();
    await saved();
    expect((await stored())[0].maxPieces).toBeUndefined();
  });

  it("a number with spaces round it saves as that number", async () => {
    await typeMax(" 12 ");
    save();
    await saved();
    expect((await stored())[0].maxPieces).toBe(12);
  });

  it("1 (the lowest allowed) saves", async () => {
    await typeMax("1");
    save();
    await saved();
    expect((await stored())[0].maxPieces).toBe(1);
  });

  it("a large whole number (1,000,000) saves", async () => {
    await typeMax("1000000");
    save();
    await saved();
    expect((await stored())[0].maxPieces).toBe(1_000_000);
  });

  it("a number past the safe-integer range is refused, not stored rounded", async () => {
    await typeMax("99999999999999999999");
    save();
    await waitFor(() => expect(screen.getByLabelText("Bin 1 max pieces")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
    expect((await stored())[0].maxPieces).toBeUndefined();
  });
});

describe("Bin rules form: clearing and toggling", () => {
  const RULED: Bin[] = [
    { code: "A-01-01", zone: "A", maxPieces: 8, oneStyleColour: true },
    { code: "A-01-02", zone: "A", maxPieces: 20 },
  ];

  it("loads a bin's saved rules into the inputs", async () => {
    await setup(FOUNDER, RULED);
    show(<LocationForm id={LOC} />);
    expect(await screen.findByLabelText("Bin 1 max pieces")).toHaveValue("8");
    expect(screen.getByRole("checkbox", { name: /for bin 1$/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /for bin 2$/ })).not.toBeChecked();
  });

  it("clearing a set max goes back to no limit", async () => {
    await setup(FOUNDER, RULED);
    show(<LocationForm id={LOC} />);
    fireEvent.change(await screen.findByLabelText("Bin 1 max pieces"), { target: { value: "" } });
    save();
    await saved();
    const [b1] = await stored();
    expect(b1.maxPieces).toBeUndefined();
    expect(b1.oneStyleColour).toBe(true);
  });

  it("toggling the checkbox off removes the flag", async () => {
    await setup(FOUNDER, RULED);
    show(<LocationForm id={LOC} />);
    const box = await screen.findByRole("checkbox", { name: /for bin 1$/ });
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    save();
    await saved();
    const [b1] = await stored();
    expect(b1.oneStyleColour).not.toBe(true);
    expect(b1.maxPieces).toBe(8);
  });

  it("changing one bin's rules leaves the other bins' rules untouched", async () => {
    await setup(FOUNDER, RULED);
    show(<LocationForm id={LOC} />);
    fireEvent.change(await screen.findByLabelText("Bin 2 max pieces"), { target: { value: "30" } });
    save();
    await saved();
    const [b1, b2] = await stored();
    expect(b1).toMatchObject({ code: "A-01-01", maxPieces: 8, oneStyleColour: true });
    expect(b2).toMatchObject({ code: "A-01-02", maxPieces: 30 });
  });

  it("removing a bin keeps the rules on the bins after it", async () => {
    await setup(FOUNDER, [{ code: "A-01-09", zone: "A" }, ...RULED]);
    show(<LocationForm id={LOC} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove bin 1" }));
    save();
    await saved();
    const bins = await stored();
    expect(bins).toHaveLength(2);
    expect(bins[0]).toMatchObject({ code: "A-01-01", maxPieces: 8, oneStyleColour: true });
    expect(bins[1]).toMatchObject({ code: "A-01-02", maxPieces: 20 });
  });

  it("a newly added bin starts with no limit and the flag off, and saves without rules", async () => {
    await setup(FOUNDER, RULED);
    show(<LocationForm id={LOC} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add bin" }));
    expect(screen.getByLabelText("Bin 3 max pieces")).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: /for bin 3$/ })).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("Bin 3 code"), { target: { value: "A-01-03" } });
    save(); // a new bin defaults to the first zone (A)
    await saved();
    const b3 = (await stored())[2];
    expect(b3.maxPieces).toBeUndefined();
    expect(b3.oneStyleColour).not.toBe(true);
  });

  it("an old location with no rules on any bin loads and saves unchanged", async () => {
    await setup(FOUNDER, null);
    const before = await stored();
    show(<LocationForm id={LOC} />);
    expect(await screen.findByLabelText("Bin 1 max pieces")).toHaveValue("");
    save();
    await saved();
    const after = await stored();
    expect(after).toHaveLength(before.length);
    for (const b of after) {
      expect(b.maxPieces).toBeUndefined();
      expect(b.oneStyleColour).not.toBe(true);
    }
  });
});

/* ---------- detail: pieces now and breaches ---------- */

describe("Bin rules detail: pieces now and breaches", () => {
  const BINS: Bin[] = [
    { code: "A-01-01", zone: "A", maxPieces: 10 }, // exactly at max
    { code: "A-01-02", zone: "A", maxPieces: 10 }, // max + 1
    { code: "A-01-03", zone: "A", maxPieces: 10 }, // several states summed to 11
    { code: "A-01-04", zone: "A", oneStyleColour: true }, // two sizes, same style-colour
    { code: "A-01-05", zone: "A", oneStyleColour: true }, // two colours
    { code: "A-01-06", zone: "A", oneStyleColour: true }, // unparseable SKU + a real one
    { code: "A-01-07", zone: "A", oneStyleColour: true }, // the same unparseable SKU in two states
    { code: "A-01-08", zone: "A", maxPieces: 5, oneStyleColour: true }, // empty, with rules
    { code: "A-01-09", zone: "A" }, // empty, no rules
    { code: "A-01-10", zone: "A", maxPieces: 2 }, // a negative row must not offset stock
    { code: "A-01-11", zone: "A" }, // holds stock, no rules
  ];
  const ROWS: BalanceRow[] = [
    held("A-01-01", "sku-pace-tee-ember-s", 10),
    held("A-01-02", "sku-pace-tee-ember-s", 11),
    held("A-01-03", "sku-pace-tee-ember-s", 4, "ready"),
    held("A-01-03", "sku-pace-tee-ember-s", 3, "held"),
    held("A-01-03", "sku-pace-tee-ember-m", 4, "reserved"),
    held("A-01-04", "sku-pace-tee-ember-s", 2),
    held("A-01-04", "sku-pace-tee-ember-xl", 2),
    held("A-01-05", "sku-pace-tee-ember-s", 1),
    held("A-01-05", "sku-pace-tee-ink-s", 1),
    held("A-01-06", "sku-WEIRD", 1),
    held("A-01-06", "sku-pace-tee-ember-s", 1),
    held("A-01-07", "legacy-123", 1, "ready"),
    held("A-01-07", "legacy-123", 1, "held"),
    { ...held("A-01-10", "sku-pace-tee-ember-s", -1), negative: true },
    held("A-01-10", "sku-pace-tee-ember-m", 3),
    held("A-01-11", "sku-pace-tee-ember-s", 5),
    // stock in another location's bin with the same code must not count here
    { ...held("A-01-09", "sku-pace-tee-ember-s", 50), locationId: "loc-store-bandra" },
  ];

  const open = async (userId = FOUNDER) => {
    await setup(userId, BINS, ROWS);
    show(<LocationDetail id={LOC} />);
    await screen.findByRole("heading", { level: 1, name: "Bhiwandi warehouse" });
    await screen.findByText("A-01-01", { selector: "td" });
  };

  it("shows the two new column headers", async () => {
    await open();
    expect(screen.getByRole("columnheader", { name: /Pieces now/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Rules/ })).toBeInTheDocument();
  });

  it("exactly at max shows 'N of M' and no breach", async () => {
    await open();
    const r = within(row("A-01-01"));
    expect(r.getByText("10 of 10")).toBeInTheDocument();
    expect(r.queryByText(OVER)).not.toBeInTheDocument();
    expect(r.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("max + 1 says over the limit by 1", async () => {
    await open();
    const r = within(row("A-01-02"));
    expect(r.getByText("11 of 10")).toBeInTheDocument();
    expect(r.getByText("Over the limit by 1")).toBeInTheDocument();
  });

  it("stock in several states is counted together", async () => {
    await open();
    const r = within(row("A-01-03"));
    expect(r.getByText("11 of 10")).toBeInTheDocument();
    expect(r.getByText("Over the limit by 1")).toBeInTheDocument();
  });

  it("two sizes of the same style-colour are not a breach", async () => {
    await open();
    const r = within(row("A-01-04"));
    expect(r.getByText("One style and colour")).toBeInTheDocument();
    expect(r.queryByText(MIXED)).not.toBeInTheDocument();
    expect(r.getByText("4")).toBeInTheDocument();
  });

  it("two colours of a one-style bin are a breach", async () => {
    await open();
    expect(within(row("A-01-05")).getByText(MIXED)).toBeInTheDocument();
  });

  it("an unparseable SKU id counts as its own style-colour (mixed with a real one is a breach)", async () => {
    await open();
    expect(within(row("A-01-06")).getByText(MIXED)).toBeInTheDocument();
  });

  it("the same unparseable SKU id in two states is still one style-colour", async () => {
    await open();
    const r = within(row("A-01-07"));
    expect(r.queryByText(MIXED)).not.toBeInTheDocument();
    expect(r.getByText("2")).toBeInTheDocument();
  });

  it("an empty bin with rules shows 0 of max and no breach", async () => {
    await open();
    const r = within(row("A-01-08"));
    expect(r.getByText("0 of 5")).toBeInTheDocument();
    expect(r.getByText("One style and colour")).toBeInTheDocument();
    expect(r.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("an empty bin without rules shows 0 and None, ignoring the same bin code at another location", async () => {
    await open();
    const r = within(row("A-01-09"));
    expect(r.getByText("0")).toBeInTheDocument();
    expect(r.getByText("None")).toBeInTheDocument();
    expect(r.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a negative balance row is not subtracted from the pieces", async () => {
    await open();
    const r = within(row("A-01-10"));
    expect(r.getByText("3 of 2")).toBeInTheDocument();
    expect(r.getByText("Over the limit by 1")).toBeInTheDocument();
  });

  it("a bin without a max is never over the limit, however full", async () => {
    await open();
    const r = within(row("A-01-11"));
    expect(r.getByText("5")).toBeInTheDocument();
    expect(r.queryByText(OVER)).not.toBeInTheDocument();
  });

  it("never prints undefined or NaN", async () => {
    await open();
    const table = row("A-01-01").closest("table")!;
    expect(table.textContent).not.toMatch(/undefined|NaN/);
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });

  it("an old location with no rules and no stock shows 0 and None on every visible bin", async () => {
    await setup(FOUNDER, null, []);
    show(<LocationDetail id={LOC} />);
    await screen.findByText("A-01-01", { selector: "td" });
    const r = within(row("A-01-01"));
    expect(r.getByText("0")).toBeInTheDocument();
    expect(r.getByText("None")).toBeInTheDocument();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/undefined|NaN/);
  });
});

/* ---------- roles ---------- */

describe("Bin rules: roles", () => {
  const BINS: Bin[] = [{ code: "A-01-01", zone: "A", maxPieces: 1, oneStyleColour: true }];
  const ROWS = [held("A-01-01", "sku-pace-tee-ember-s", 1), held("A-01-01", "sku-pace-tee-ink-s", 1)];

  it.each([
    ["store manager", "usr-priya"],
    ["warehouse", "usr-rajesh"],
    ["auditor", "usr-anil"],
    ["sourcing", "usr-aditi"],
    ["finance", "usr-farah"],
  ])("%s sees the rules and breaches on the detail, read-only", async (_role, userId) => {
    await setup(userId, BINS, ROWS);
    show(<LocationDetail id={LOC} />);
    await screen.findByText("A-01-01", { selector: "td" });
    const r = within(row("A-01-01"));
    expect(r.getByText("2 of 1")).toBeInTheDocument();
    expect(r.getByText("Over the limit by 1")).toBeInTheDocument();
    expect(r.getByText(MIXED)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it.each([
    ["store manager", "usr-priya"],
    ["warehouse", "usr-rajesh"],
    ["auditor", "usr-anil"],
  ])("%s gets the read-only notice on the form and no rule inputs", async (_role, userId) => {
    await setup(userId, BINS);
    show(<LocationForm id={LOC} />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByLabelText("Bin 1 max pieces")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("the founder can edit the rules and has the Edit link on the detail", async () => {
    await setup(FOUNDER, BINS, ROWS);
    show(<LocationDetail id={LOC} />);
    expect(await screen.findByRole("link", { name: "Edit location" })).toBeInTheDocument();
  });
});
