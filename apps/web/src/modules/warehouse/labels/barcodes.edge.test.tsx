import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { assignGtins, ean13Modules } from "@enzi/domain/product/gtin";
import { toast } from "@enzi/ui";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { CompanyPage } from "@/src/modules/settings/company-page";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { transferRepo } from "@/src/modules/stock/transfers/data";
import { LabelSheet } from "./label-sheet";

// E6.3 edge cases (spec e6 §2.1 R2/R3/R5/R7/R8, §4.1, §4.4): prefix field, bulk assign on the company page, EAN-13 on SKU labels.
let query = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(query), usePathname: () => "/" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  window.print = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  query = "";
  vi.mocked(toast).mockClear();
});

const FOUNDER = "usr-sujith";
const FINANCE = "usr-farah";
const SOURCING = "usr-aditi";
const WAREHOUSE = "usr-rajesh";
const IN_STORE = "In-store only: numbers starting with 20-29 work in your own stores and website, not at other retailers or marketplaces.";
const DIGITS = "Use digits only for the GS1 prefix.";
const LENGTH = "Use 7 to 10 digits for the GS1 prefix.";
const NO_PREFIX = "Set a GS1 prefix on the ENZI India company first.";
const ALL_DONE = "Every SKU of an active style has a barcode.";
const COMPANIES = "enzi:v1:companies";
const STYLES = "enzi:v1:styles";

const as = (id: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(ui, { wrapper: AppProviders });
};
const storedCompany = (id: string) => {
  const raw = localStorage.getItem(COMPANIES);
  return raw === null ? undefined : (JSON.parse(raw) as Record<string, unknown>[]).find((c) => c.id === id);
};
const allGtins = async () => Object.fromEntries((await styleRepo.list({ pageSize: 10_000 })).items.flatMap((s) => Object.entries(s.gtins ?? {})));
const openDialog = async (name: "ENZI India" | "ENZI Singapore") => {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  return screen.findByRole("dialog");
};
const typePrefix = (value: string) => fireEvent.change(screen.getByLabelText("GS1 prefix"), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
/** Saves a new India prefix through the dialog (blank removes it). */
const setPrefix = async (value: string) => {
  await openDialog("ENZI India");
  typePrefix(value);
  save();
  await closed();
};
/** The demo step without the page: the same domain call the hook makes, written with the repository. */
const assignAll = async (prefix = "2000000") => {
  const r = assignGtins((await styleRepo.list({ pageSize: 10_000 })).items, prefix);
  if (!r.ok) throw new Error(r.error);
  for (const s of r.styles) await styleRepo.update(s.id, { gtins: s.gtins });
};

describe("R2 GS1 prefix in the India dialog", () => {
  it("checks digits before length, so a short prefix with a letter gets the digits sentence", async () => {
    as(FOUNDER, <CompanyPage />);
    await openDialog("ENZI India");
    typePrefix("12a");
    save();
    expect(await screen.findByText(DIGITS)).toBeInTheDocument();
    expect(screen.queryByText(LENGTH)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(localStorage.getItem(COMPANIES)).toBeNull();
  });

  it.each([
    ["200000", LENGTH],
    ["2000000", null],
    ["2000000001", null],
    ["20000000011", LENGTH],
  ])("prefix %s (length boundary) → %s", async (value, refusal) => {
    as(FOUNDER, <CompanyPage />);
    await openDialog("ENZI India");
    typePrefix(value);
    save();
    if (refusal) {
      expect(await screen.findByText(refusal)).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(localStorage.getItem(COMPANIES)).toBeNull();
    } else {
      await closed();
      expect(storedCompany("co-in")?.gs1Prefix).toBe(value);
    }
  });

  it("trims the prefix before checking and saving", async () => {
    as(FOUNDER, <CompanyPage />);
    await setPrefix("  8901234  ");
    expect(storedCompany("co-in")?.gs1Prefix).toBe("8901234");
  });

  it("a blank prefix saves with no gs1Prefix key, and the card says Not set with no in-store note", async () => {
    as(FOUNDER, <CompanyPage />);
    expect(await screen.findByText(IN_STORE)).toBeInTheDocument();
    await setPrefix("   ");
    const row = storedCompany("co-in");
    expect(row).toBeDefined();
    expect(Object.keys(row ?? {})).not.toContain("gs1Prefix");
    expect(await screen.findByText("Not set")).toBeInTheDocument();
    expect(screen.queryByText(IN_STORE)).not.toBeInTheDocument();
  });

  it("shows the hint, and the in-store note only for a prefix starting with 2", async () => {
    as(FOUNDER, <CompanyPage />);
    const dialog = await openDialog("ENZI India");
    expect(within(dialog).getByText("Barcodes already given keep their number.")).toBeInTheDocument();
    expect(within(dialog).getByText(IN_STORE)).toBeInTheDocument();
    typePrefix("8901234");
    expect(within(dialog).queryByText(IN_STORE)).not.toBeInTheDocument();
    typePrefix("2999999");
    expect(within(dialog).getByText(IN_STORE)).toBeInTheDocument();
    typePrefix("8901234");
    save();
    await closed();
    expect(await screen.findByText("8901234")).toBeInTheDocument();
    expect(screen.queryByText(IN_STORE)).not.toBeInTheDocument();
  });

  it("Singapore has no GS1 prefix field or fact, and its save writes no gs1Prefix", async () => {
    as(FOUNDER, <CompanyPage />);
    const dialog = await openDialog("ENZI Singapore");
    expect(within(dialog).queryByLabelText("GS1 prefix")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(IN_STORE)).not.toBeInTheDocument();
    save();
    await closed();
    expect(Object.keys(storedCompany("co-sg") ?? {})).not.toContain("gs1Prefix");
    expect(screen.getAllByText("GS1 prefix")).toHaveLength(1); // the India fact only
  });
});

describe("R3 bulk assign on the company page", () => {
  it("the button counts live: 228, toast, then the Every SKU sentence and no button", async () => {
    as(FOUNDER, <CompanyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" }));
    expect(await screen.findByText(ALL_DONE)).toBeInTheDocument();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("228 SKUs got a barcode.");
    expect(screen.queryByRole("button", { name: /^Give barcodes/ })).not.toBeInTheDocument();
    const gtins = await allGtins();
    expect(Object.keys(gtins)).toHaveLength(228);
    expect(gtins["sku-pace-tee-ember-s"]).toBe("2000000001166");
  });

  it("uses the singular form for 1 SKU, and the new GTIN is the next one, never a reused number", async () => {
    await assignAll();
    const pace = await styleRepo.get("sty-pace-tee");
    await styleRepo.update("sty-pace-tee", { gtins: Object.fromEntries(Object.entries(pace?.gtins ?? {}).filter(([sku]) => sku !== "sku-pace-tee-ember-s")) });
    as(FOUNDER, <CompanyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 1 SKU" }));
    expect(await screen.findByText(ALL_DONE)).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("1 SKU got a barcode.");
    expect((await allGtins())["sku-pace-tee-ember-s"]).toBe("2000000002293");
  });

  it("with no prefix the button still shows, and clicking says set a prefix and writes nothing", async () => {
    as(FOUNDER, <CompanyPage />);
    await setPrefix("");
    vi.mocked(toast).mockClear(); // the "is saved." toast from the dialog
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(NO_PREFIX);
    expect(toast).not.toHaveBeenCalled();
    expect(localStorage.getItem(STYLES)).toBeNull();
    expect(screen.getByRole("button", { name: "Give barcodes to 228 SKUs" })).toBeInTheDocument();
  });

  it("a 10-digit prefix without room refuses with the exact capacity sentence and writes nothing", async () => {
    as(FOUNDER, <CompanyPage />);
    await setPrefix("2000000001");
    vi.mocked(toast).mockClear(); // the "is saved." toast from the dialog
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The GS1 prefix 2000000001 has room for 99 barcodes: 0 are used and 228 SKUs need one. Use a shorter prefix.",
    );
    expect(toast).not.toHaveBeenCalled();
    expect(localStorage.getItem(STYLES)).toBeNull();
  });

  it("a changed prefix keeps every GTIN already given; only new SKUs get the new prefix", async () => {
    await assignAll();
    const before = await allGtins();
    await styleRepo.update("sty-pace-tee", { gtins: {} });
    as(FOUNDER, <CompanyPage />);
    await setPrefix("8901234");
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 18 SKUs" }));
    expect(await screen.findByText(ALL_DONE)).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("18 SKUs got a barcode.");
    const after = await allGtins();
    for (const [sku, gtin] of Object.entries(before)) if (!sku.startsWith("sku-pace-tee-")) expect(after[sku]).toBe(gtin);
    const pace = Object.entries(after).filter(([sku]) => sku.startsWith("sku-pace-tee-"));
    expect(pace).toHaveLength(18);
    for (const [, gtin] of pace) expect(gtin).toMatch(/^8901234\d{6}$/);
    expect(new Set(Object.values(after)).size).toBe(Object.keys(after).length);
  });

  it("finance (money.post, no style.manage) sees no button; sourcing (style.manage) does", async () => {
    const view = as(FINANCE, <CompanyPage />);
    await screen.findByRole("button", { name: "Edit ENZI India" });
    expect(screen.queryByRole("button", { name: /^Give barcodes/ })).not.toBeInTheDocument();
    expect(screen.queryByText(ALL_DONE)).not.toBeInTheDocument();
    view.unmount();
    as(SOURCING, <CompanyPage />);
    expect(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" })).toBeInTheDocument();
  });
});

describe("R5 EAN-13 on SKU labels", () => {
  const sheet = async (q: string) => {
    query = q;
    const view = as(WAREHOUSE, <LabelSheet />);
    return { ...view, list: await screen.findByRole("list", { name: "Labels" }) };
  };
  const labelFor = (list: HTMLElement, code: string) => within(list).getAllByText(code)[0].closest("li") as HTMLElement;

  it("before the assign each SKU label reads No barcode yet and has no SVG", async () => {
    const { list } = await sheet("kind=sku&style=sty-pace-tee&copies=1");
    expect(within(list).getAllByText("No barcode yet")).toHaveLength(18);
    expect(list.querySelectorAll("svg")).toHaveLength(0);
  });

  it("Pace Tee Ember S draws Barcode 2000000001166: 113 modules with 11 + 7 quiet zones, bars = ean13Modules", async () => {
    await assignAll();
    const { list } = await sheet("kind=sku&style=sty-pace-tee&copies=1");
    const li = labelFor(list, "ENZ-SS27-PACE-TEE-EMBER-S");
    const svg = within(li).getByRole("img", { name: "Barcode 2000000001166" });
    expect(svg.tagName.toLowerCase()).toBe("svg");
    const [, , w] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);
    expect(w).toBe(113);
    expect(parseFloat(svg.getAttribute("width") ?? "")).toBeCloseTo(37.3, 1);
    expect(svg.getAttribute("height")).toBe("22.9mm");
    expect(svg.getAttribute("fill") ?? "").not.toMatch(/#|rgb|hsl/i);
    const drawn = Array(w).fill("0");
    for (const m of (svg.querySelector("path")?.getAttribute("d") ?? "").matchAll(/M([\d.]+) [\d.]+h([\d.]+)/g))
      for (let x = Number(m[1]); x < Number(m[1]) + Number(m[2]); x++) drawn[x] = "1";
    const modules = ean13Modules("2000000001166");
    expect(modules).toHaveLength(95);
    expect(drawn.slice(0, 11).join("")).toBe("0".repeat(11));
    expect(drawn.slice(11, 106).join("")).toBe(modules);
    expect(drawn.slice(106).join("")).toBe("0".repeat(7));
  });

  it("prints the 13 digits in mono under the bars, and each label carries its own SKU's GTIN", async () => {
    await assignAll();
    const { list } = await sheet("kind=sku&style=sty-pace-tee&copies=1");
    const li = labelFor(list, "ENZ-SS27-PACE-TEE-EMBER-S");
    const digits = within(li).getByText("2000000001166");
    expect(digits).toHaveClass("font-mono");
    const svg = within(li).getByRole("img", { name: "Barcode 2000000001166" });
    expect(svg.compareDocumentPosition(digits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(list).getAllByRole("img", { name: /^Barcode 2000000\d{6}$/ })).toHaveLength(18);
    expect(within(list).queryByText("No barcode yet")).not.toBeInTheDocument();
    const gtins = await allGtins();
    for (const s of ["xs", "m", "xxl"]) {
      const code = `ENZ-SS27-PACE-TEE-EMBER-${s.toUpperCase()}`;
      expect(within(labelFor(list, code)).getByRole("img", { name: `Barcode ${gtins[`sku-pace-tee-ember-${s}`]}` })).toBeInTheDocument();
    }
  });

  it("copies multiply the SVGs: 3 copies of 18 SKUs is 54, three of them for Ember S", async () => {
    await assignAll();
    const { list } = await sheet("kind=sku&style=sty-pace-tee&copies=3");
    expect(within(list).getAllByRole("img", { name: /^Barcode / })).toHaveLength(54);
    expect(within(list).getAllByRole("img", { name: "Barcode 2000000001166" })).toHaveLength(3);
  });

  it("the thumbnail sits inside print:hidden on every SKU label; the barcode does not", async () => {
    await assignAll();
    const { list } = await sheet("kind=sku&style=sty-pace-tee&copies=1");
    for (const li of within(list).getAllByRole("listitem")) {
      const hidden = li.querySelector(".print\\:hidden");
      expect(hidden).not.toBeNull();
      expect(hidden?.querySelector("img, [data-slot='swatch']")).not.toBeNull();
      expect(li.querySelector("svg")?.closest(".print\\:hidden")).toBeNull();
    }
    const ember = labelFor(list, "ENZ-SS27-PACE-TEE-EMBER-S");
    expect(within(ember).getByRole("img", { name: "Pace Tee Ember" }).closest(".print\\:hidden")).not.toBeNull();
  });

  it.each(["kind=bin&zone=all", "kind=carton&transfer=tr-seed-3"])("'%s' labels have no SVG and no No barcode yet, even after the assign", async (q) => {
    await transferRepo.update("tr-seed-3", { cartons: [{ code: "TR-000003-C1", lines: [{ skuId: "sku-pace-tee-ember-s", qty: 2 }] }] });
    await assignAll();
    const { list } = await sheet(q);
    expect(within(list).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(list.querySelectorAll("svg")).toHaveLength(0);
    expect(within(list).queryByText("No barcode yet")).not.toBeInTheDocument();
    expect(list.querySelector(".print\\:hidden")).toBeNull();
  });
});
