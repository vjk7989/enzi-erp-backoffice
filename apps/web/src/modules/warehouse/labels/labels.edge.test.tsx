import { fireEvent, screen, within } from "@testing-library/react";
import { skusOf } from "@enzi/domain/product/style";
import { usePathname } from "next/navigation";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { AreaGuard } from "@/src/shell/area-guard";
import { LabelSheet, MAX_COPIES } from "./label-sheet";
import { LabelsPage } from "./labels-page";

// S4.2.9 edge cases: params, exact label counts, cartons, print button, display tokens, access.
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
  usePathname: vi.fn(() => "/warehouse/labels"),
}));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  query = "";
  window.print = vi.fn();
});

const WAREHOUSE = "usr-rajesh";
const COPIES_MSG = `Copies must be a whole number from 1 to ${MAX_COPIES}.`;
const pick = async (label: string | RegExp, option: string | RegExp) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const sheet = async (q: string) => {
  query = q;
  const view = renderAs(<LabelSheet />, WAREHOUSE);
  return view;
};
const labelItems = async () => within(await screen.findByRole("list", { name: "Labels" })).getAllByRole("listitem");
const paceTeeSkus = async () => skusOf((await styleRepo.get("sty-pace-tee"))!);
const bhiwandi = async () => (await locationRepo.get("loc-bhiwandi"))!;
const expectProblem = async (text: string | RegExp) => {
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Labels" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to labels" })).toHaveAttribute("href", "/warehouse/labels");
};

describe("Label sheet params", () => {
  it.each([
    ["", "Choose what to print."],
    ["kind=", "Choose what to print."],
    ["kind=label", "Choose what to print."],
    ["kind=SKU&style=sty-pace-tee", "Choose what to print."],
    ["style=sty-pace-tee&copies=2", "Choose what to print."],
    ["kind=sku", "We can't find that style."],
    ["kind=sku&style=", "We can't find that style."],
    ["kind=sku&style=sty-pace-tee%26copies%3D2", "We can't find that style."],
    ["kind=bin", "We can't find that zone."],
    ["kind=bin&zone=", "We can't find that zone."],
    ["kind=bin&zone=a", "We can't find that zone."],
    ["kind=bin&zone=Rack%20A", "We can't find that zone."],
    ["kind=carton", "We can't find that transfer."],
    ["kind=carton&transfer=tr-seed-1%20", "We can't find that transfer."],
    ["kind=carton&transfer=tr-seed-1", "No cartons yet."],
  ])("'%s' gives a plain message with a back link", async (q, text) => {
    await sheet(q);
    await expectProblem(text);
  });

  it.each(["0", "51", "1.5", "-1", "abc", "", "99999999999999999999", "1e309", "Infinity", "NaN"])("copies=%s is rejected with the range message", async (c) => {
    await sheet(`kind=sku&style=sty-pace-tee&copies=${encodeURIComponent(c)}`);
    await expectProblem(COPIES_MSG);
  });

  it.each([
    [1, 1],
    [MAX_COPIES, MAX_COPIES],
  ])("copies=%i (a limit) is accepted: labels = copies x SKUs exactly", async (c, n) => {
    const skus = await paceTeeSkus();
    await sheet(`kind=sku&style=sty-pace-tee&copies=${c}`);
    expect(await labelItems()).toHaveLength(skus.length * n);
  });

  it("a missing copies param prints one label per SKU", async () => {
    const skus = await paceTeeSkus();
    await sheet("kind=sku&style=sty-pace-tee");
    expect(await labelItems()).toHaveLength(skus.length);
  });

  it("percent-encoded ids decode to the real record", async () => {
    const skus = await paceTeeSkus();
    await sheet("kind=sku&style=sty%2Dpace%2Dtee&copies=%33");
    expect(await labelItems()).toHaveLength(skus.length * 3);
  });

  it("duplicated params: the first value wins", async () => {
    const skus = await paceTeeSkus();
    await sheet("kind=sku&kind=bin&style=sty-pace-tee&style=nope&copies=2&copies=99");
    expect(await labelItems()).toHaveLength(skus.length * 2);
  });
});

describe("SKU labels", () => {
  it("each SKU appears exactly `copies` times with style name, size and colour", async () => {
    const style = (await styleRepo.get("sty-pace-tee"))!;
    const skus = skusOf(style);
    await sheet("kind=sku&style=sty-pace-tee&copies=3");
    const items = await labelItems();
    expect(items).toHaveLength(skus.length * 3);
    for (const sku of skus) {
      const mine = items.filter((li) => li.querySelector("p")?.textContent === sku.code);
      expect(mine).toHaveLength(3);
      for (const li of mine) {
        expect(li).toHaveTextContent(style.name);
        expect(li).toHaveTextContent(`Size ${sku.size}`);
        expect(li).toHaveTextContent(`Colour ${sku.colour.name}`);
      }
    }
  });
});

describe("Bin labels", () => {
  it("'all' prints every bin of the first place with bins, exactly once each", async () => {
    const place = await bhiwandi();
    await sheet("kind=bin&zone=all");
    const codes = (await labelItems()).map((li) => li.querySelector("p")?.textContent);
    expect(codes).toHaveLength(place.bins!.length);
    expect(new Set(codes)).toEqual(new Set(place.bins!.map((b) => b.code)));
  });

  it.each(["A", "B", "R"])("zone %s prints exactly that zone's bins with its code and name", async (z) => {
    const place = await bhiwandi();
    const bins = place.bins!.filter((b) => b.zone === z);
    const name = place.zones!.find((x) => x.code === z)!.name;
    await sheet(`kind=bin&zone=${z}`);
    const items = await labelItems();
    expect(items).toHaveLength(bins.length);
    for (const li of items) expect(li).toHaveTextContent(`Zone ${z} · ${name}`);
  });

  it("a zone code with reserved characters round-trips from the page link to the sheet", async () => {
    const place = await bhiwandi();
    const odd = "Z&1 /é";
    await locationRepo.update("loc-bhiwandi", {
      zones: [...place.zones!, { code: odd, name: "Odd zone", kind: "storage" }],
      bins: [...place.bins!, { code: "Z-01-01", zone: odd }],
    } as never);
    const page = renderAs(<LabelsPage />, WAREHOUSE);
    await pick(/^Zone at/, `${odd} · Odd zone`);
    const href = screen.getByRole("link", { name: "Print bin labels" }).getAttribute("href")!;
    expect(href).toBe(`/warehouse/labels/print?${new URLSearchParams({ kind: "bin", zone: odd })}`);
    page.unmount();
    await sheet(href.split("?")[1]!);
    const items = await labelItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent(`Z-01-01Zone ${odd} · Odd zone`);
  });
});

describe("Carton labels", () => {
  const cartons = [
    { code: "TR-000003-C1", lines: [{ skuId: "sku-pace-tee-ember-m", qty: 4 }, { skuId: "sku-pace-tee-ember-l", qty: 2 }] },
    { code: "TR-000003-C2", lines: [{ skuId: "sku-pace-tee-ember-s", qty: 1 }] },
  ];

  it("prints one label per carton with the code, the destination store and the piece total", async () => {
    await transferRepo.update("tr-seed-3", { cartons });
    await sheet("kind=carton&transfer=tr-seed-3");
    const items = await labelItems();
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("TR-000003-C1");
    expect(items[0]).toHaveTextContent("To Hyderabad Jubilee Hills store");
    expect(items[0]).toHaveTextContent("6 pieces");
    expect(items[1]).toHaveTextContent("TR-000003-C2");
    expect(items[1]).toHaveTextContent("1 pieces");
  });

  it("an empty carton list counts as no cartons", async () => {
    await transferRepo.update("tr-seed-3", { cartons: [] });
    await sheet("kind=carton&transfer=tr-seed-3");
    await expectProblem("No cartons yet.");
  });

  it("decimal quantities add up without float noise", async () => {
    await transferRepo.update("tr-seed-3", { cartons: [{ code: "TR-000003-C1", lines: [{ skuId: "a", qty: 0.1 }, { skuId: "b", qty: 0.2 }] }] });
    await sheet("kind=carton&transfer=tr-seed-3");
    expect((await labelItems())[0]).toHaveTextContent(/^TR-000003-C1To Hyderabad Jubilee Hills store0\.3 pieces$/);
  });

  it("the page lists only transfers that have cartons", async () => {
    await transferRepo.update("tr-seed-3", { cartons });
    renderAs(<LabelsPage />, WAREHOUSE);
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Transfer" }), { key: "Enter" });
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([(await transferRepo.get("tr-seed-3"))!.number]);
  });
});

describe("Print button", () => {
  it("calls window.print once per click", async () => {
    await sheet("kind=bin&zone=all");
    const button = await screen.findByRole("button", { name: "Print or save as PDF" });
    expect(window.print).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(window.print).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(window.print).toHaveBeenCalledTimes(2);
  });

  it("button and note sit inside print:hidden; the labels do not", async () => {
    await sheet("kind=bin&zone=all");
    const button = await screen.findByRole("button", { name: "Print or save as PDF" });
    expect(button.closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByText("SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text.").closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByRole("list", { name: "Labels" }).closest(".print\\:hidden")).toBeNull();
  });

  it("a problem page has no print button", async () => {
    await sheet("kind=nope");
    await screen.findByText("Choose what to print.");
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).not.toBeInTheDocument();
  });
});

describe("Display", () => {
  const RAW = /(?:^|\s|:)(?:bg|text|border|ring|fill|stroke|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d+)?\b|-\[#|#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i;

  it.each(["kind=sku&style=sty-pace-tee&copies=2", "kind=bin&zone=all", "kind=carton&transfer=tr-seed-3"])("'%s' shows no undefined/NaN and no raw colours", async (q) => {
    await transferRepo.update("tr-seed-3", { cartons: [{ code: "TR-000003-C1", lines: [{ skuId: "x", qty: 2 }] }] });
    const { container } = await sheet(q);
    await labelItems();
    expect(container.textContent).not.toMatch(/undefined|NaN|null|\[object/);
    for (const el of container.querySelectorAll("[class]")) expect(el.getAttribute("class")).not.toMatch(RAW);
    // E6.3: the ItemImage swatch fallback may set a background, but only from a --swatch-* token, never a raw colour.
    for (const el of container.querySelectorAll("[style]")) {
      const style = el.getAttribute("style") ?? "";
      expect(style).not.toMatch(RAW);
      expect(style).not.toMatch(/\b(?:red|orange|yellow|green|blue|purple|pink|black|white|gr[ae]y|brown)\b/i);
      for (const decl of style.split(";").filter((d) => /colou?r|background|border/i.test(d))) expect(decl).toMatch(/^\s*background:\s*var\(--swatch-[a-z-]+\)\s*$/);
    }
  });

  it("label code is large monospace; label border uses a token colour", async () => {
    await sheet("kind=bin&zone=A");
    for (const li of await labelItems()) {
      expect(li.className).toMatch(/\bborder-foreground\b/);
      expect(li.querySelector("p")).toHaveClass("font-mono", "text-2xl");
    }
  });

  it("the labels page shows no undefined/NaN and no raw colours", async () => {
    const { container } = renderAs(<LabelsPage />, WAREHOUSE);
    await screen.findByRole("link", { name: "Print bin labels" });
    await pick("Style", "Pace Tee");
    expect(container.textContent).not.toMatch(/undefined|NaN/);
    for (const el of container.querySelectorAll("[class]")) expect(el.getAttribute("class")).not.toMatch(RAW);
  });
});

describe("Access", () => {
  const guarded = (userId: string, path: string, ui: React.ReactElement) => {
    vi.mocked(usePathname).mockReturnValue(path);
    return renderAs(<AreaGuard>{ui}</AreaGuard>, userId);
  };

  it.each(["usr-kabir", "usr-farah", "usr-priya", "usr-neha"])("%s gets the access page on /warehouse/labels and the print sheet", async (id) => {
    const first = guarded(id, "/warehouse/labels", <LabelsPage />);
    expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "SKU labels" })).not.toBeInTheDocument();
    first.unmount();
    localStorage.clear();
    query = "kind=bin&zone=all";
    guarded(id, "/warehouse/labels/print", <LabelSheet />);
    expect(screen.getByText("You don't have access to Warehouse.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Print or save as PDF" })).not.toBeInTheDocument();
  });

  it.each(["usr-rajesh", "usr-sujith", "usr-meera", "usr-anil", "usr-aditi"])("%s sees the labels page", async (id) => {
    guarded(id, "/warehouse/labels", <LabelsPage />);
    expect(await screen.findByRole("heading", { name: "SKU labels" })).toBeInTheDocument();
    expect(screen.queryByText(/You don't have access/)).not.toBeInTheDocument();
  });

  it("sourcing (usr-aditi, in the Warehouse area since S4.2.6) can open the print sheet and print", async () => {
    query = "kind=bin&zone=all";
    guarded("usr-aditi", "/warehouse/labels/print", <LabelSheet />);
    expect(await screen.findByRole("button", { name: "Print or save as PDF" })).toBeInTheDocument();
    expect(screen.queryByText(/You don't have access/)).not.toBeInTheDocument();
  });
});
