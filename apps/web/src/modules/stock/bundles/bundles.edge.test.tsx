import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundleAvailable } from "@enzi/domain/product/bundle";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ledgerRepo } from "../ledger/data";
import { BundleDetail } from "./bundle-detail";
import { BundleForm } from "./bundle-form";
import { bundleRepo } from "./data";

// E7.1 edge cases, written from the diff and docs/bmad/epics/e7-bundles-conversion.md §2.1 R1, R8, R9 and §6 E7.1 AC 4-7.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/bundles" }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const as = (user: string) => localStorage.setItem(SESSION_KEY, user);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const READ_ONLY = "You can view this but not change it.";
const EMBER_M = "ENZ-SS27-PACE-TEE-EMBER-M";
const SAGE_M = "ENZ-SS27-FLEX-JOGGER-SAGE-M";
const CLASSIC_M = "ENZ-SS27-CLASSIC-TEE-BONE-M";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  resetAll();
  as("usr-aditi");
  toast.mockClear();
});

/** Fills a new-bundle form; waits until the item codes are matched against the loaded styles. */
async function fill({ code, name, price, items, mrp }: { code: string; name: string; price: string; items: [string, string]; mrp: string }) {
  ui(<BundleForm />);
  type(await screen.findByLabelText("Code"), code);
  type(screen.getByLabelText("Name"), name);
  type(screen.getByLabelText("Price (₹)"), price);
  const [one, two] = screen.getAllByLabelText("Item code");
  await waitFor(() => {
    type(one!, items[0]);
    type(two!, items[1]);
    expect(screen.getByText(`MRP of items ${mrp}`)).toBeInTheDocument();
  });
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Save bundle" }));
const nothingWritten = async () => {
  expect(toast).not.toHaveBeenCalled();
  expect((await bundleRepo.list()).total).toBe(2);
};

describe("E7.1 AC4 / R1 / R9 form: refusals write nothing", () => {
  it("refuses a price 0.01 above the MRP sum under the price field; Save stays enabled", async () => {
    await fill({ code: "BND-SET-A", name: "Set A", price: "5798.01", items: [EMBER_M, SAGE_M], mrp: "₹5,798.00" });
    save();
    expect(
      await screen.findByText("The bundle price ₹5,798.01 is above the ₹5,798.00 MRP of its items. Sell at or below MRP."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save bundle" })).toBeEnabled();
    await nothingWritten();
  });

  it("accepts price = MRP sum, upper-cases and trims the code, trims the name", async () => {
    await fill({ code: "  bnd-set-b ", name: "  Set B ", price: "5798", items: [EMBER_M, SAGE_M], mrp: "₹5,798.00" });
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Bundle BND-SET-B saved."));
    const row = (await bundleRepo.list()).items.find((b) => b.code === "BND-SET-B");
    expect(row).toMatchObject({ name: "Set B", price: 5798, skuIds: ["sku-pace-tee-ember-m", "sku-flex-jogger-sage-m"] });
  });

  it("refuses a price that is not a number", async () => {
    await fill({ code: "BND-SET-C", name: "Set C", price: "abc", items: [EMBER_M, SAGE_M], mrp: "₹5,798.00" });
    save();
    expect(await screen.findByText("Enter a bundle price above ₹0 in rupees and paise.")).toBeInTheDocument();
    await nothingWritten();
  });

  it("quotes a discontinued style's SKU code and refuses it", async () => {
    await fill({ code: "BND-SET-D", name: "Set D", price: "1000", items: [EMBER_M, CLASSIC_M], mrp: "₹2,499.00" });
    save();
    expect(await screen.findByText(`${CLASSIC_M} is not a SKU of an active style.`)).toBeInTheDocument();
    await nothingWritten();
  });

  it("finds the same SKU typed in two cases as listed twice", async () => {
    await fill({ code: "BND-SET-E", name: "Set E", price: "1000", items: [EMBER_M, EMBER_M.toLowerCase()], mrp: "₹4,998.00" });
    save();
    expect(await screen.findByText("Pace Tee · Ember · M is listed twice. A bundle holds one of each item.")).toBeInTheDocument();
    await nothingWritten();
  });

  it("refuses an edit to another bundle's code and leaves the record as it was", async () => {
    ui(<BundleForm id="bnd-run-kit" />);
    type(await screen.findByLabelText("Code"), "bnd-tee-trio");
    save();
    expect(await screen.findByText("Another bundle already uses BND-TEE-TRIO.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(await bundleRepo.get("bnd-run-kit")).toMatchObject({ code: "BND-RUN-KIT", name: "Run kit", price: 4999 });
  });
});

describe("E7.1 AC5 detail", () => {
  it("shows the Tee trio shares with ties to the earlier item and a total equal to the price", async () => {
    ui(<BundleDetail id="bnd-tee-trio" />);
    const items = await screen.findByRole("table", { name: "Items" });
    expect(within(items).getAllByText("₹1,999.67")).toHaveLength(2);
    expect(within(items).getByText("₹1,999.66")).toBeInTheDocument();
    expect(within(items).getByRole("row", { name: /Total.*₹7,497\.00.*₹5,999\.00/ })).toBeInTheDocument();
  });

  it("lists every store and only stores under Can sell now, each = bundleAvailable on the seed ledger", async () => {
    ui(<BundleDetail id="bnd-tee-trio" />);
    const stores = await screen.findByRole("table", { name: "Can sell now" });
    const bundle = (await bundleRepo.get("bnd-tee-trio"))!;
    const ledger = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const want: [string, string][] = [
      ["Mumbai Bandra store", "loc-store-bandra"],
      ["Delhi Khan Market store", "loc-store-khan"],
      ["Bengaluru Indiranagar store", "loc-store-indira"],
      ["Hyderabad Jubilee Hills store", "loc-store-jubilee"],
    ];
    for (const [name, id] of want) {
      const n = bundleAvailable(bundle, ledger, id);
      await waitFor(() => expect(within(stores).getByRole("row", { name: new RegExp(`${name}.*\\b${n}$`) })).toBeInTheDocument());
    }
    expect(within(stores).queryByText("Bhiwandi warehouse")).not.toBeInTheDocument();
    expect(within(stores).queryByText("ENZI head office Mumbai")).not.toBeInTheDocument();
  });

  it("says the bundle is not found for an unknown id", async () => {
    ui(<BundleDetail id="bnd-nope" />);
    expect(await screen.findByText("We could not find this bundle.")).toBeInTheDocument();
  });
});

describe("E7.1 AC6 / R8 permission", () => {
  it("gives a sourcing user an Edit link to the edit URL with the same id", async () => {
    ui(<BundleDetail id="bnd-run-kit" />);
    const edit = await screen.findByRole("link", { name: "Edit" });
    expect(edit).toHaveAttribute("href", "/stock/bundles/edit?id=bnd-run-kit");
  });

  it.each(["usr-priya", "usr-farah"])("shows %s the read-only notice on a new-bundle form, with no Save", async (user) => {
    as(user);
    ui(<BundleForm />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save bundle" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Code")).not.toBeInTheDocument();
  });

  it.each(["usr-priya", "usr-farah"])("gives %s no Edit on the Tee trio detail", async (user) => {
    as(user);
    ui(<BundleDetail id="bnd-tee-trio" />);
    await screen.findByRole("table", { name: "Items" });
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
  });
});

describe("E7.1 AC7 design system", () => {
  const root = join(__dirname, "../../../../app/(console)/stock/bundles");
  const files = [
    join(__dirname, "bundles-list.tsx"),
    join(__dirname, "bundle-form.tsx"),
    join(__dirname, "bundle-detail.tsx"),
    join(__dirname, "data.ts"),
    join(root, "page.tsx"),
    join(root, "edit/page.tsx"),
    join(root, "view/page.tsx"),
  ];

  it.each(files)("has no raw table, button, input or select in %s", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/<(table|thead|tbody|tr|td|th|button|input|select|textarea)[\s>/]/);
  });
});
