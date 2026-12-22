import { bundleAvailable } from "@enzi/domain/product/bundle";
import { assignGtins } from "@enzi/domain/product/gtin";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ledgerRepo } from "../ledger/data";
import { ALL, styleRepo } from "../styles/data";
import { BundleDetail } from "./bundle-detail";
import { BundleForm } from "./bundle-form";
import { BundlesList } from "./bundles-list";
import { bundleRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/bundles" }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const as = (user: string) => localStorage.setItem(SESSION_KEY, user);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  resetAll();
  as("usr-aditi");
  toast.mockClear();
});

async function barcode(skuId: string): Promise<string> {
  const r = assignGtins((await styleRepo.list(ALL)).items, "8901234");
  if (!r.ok) throw new Error(r.error);
  for (const s of r.styles) await styleRepo.update(s.id, { gtins: s.gtins });
  return r.styles.find((s) => s.gtins?.[skuId])!.gtins![skuId]!;
}

describe("Bundles", () => {
  it("lists the 2 seed bundles and filters by status", async () => {
    ui(<BundlesList />);
    expect(await screen.findByText("BND-RUN-KIT")).toBeInTheDocument();
    expect(screen.getByText("BND-TEE-TRIO")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New bundle" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(await screen.findByRole("option", { name: "Discontinued" }));
    expect(screen.queryByText("BND-RUN-KIT")).not.toBeInTheDocument();
    expect(screen.getByText("No bundle matches this filter.")).toBeInTheDocument();
  });

  it("creates a bundle from a code and a barcode, then edits it under the same id", async () => {
    const gtin = await barcode("sku-flex-jogger-sage-m");
    const first = ui(<BundleForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save bundle" }));
    expect(await screen.findByText("Enter a name for the bundle.")).toBeInTheDocument();
    expect(screen.getByText("A bundle needs at least 2 items.")).toBeInTheDocument();
    type(screen.getByLabelText("Code"), "bnd-set-a");
    type(screen.getByLabelText("Name"), "Set A");
    type(screen.getByLabelText("Price (₹)"), "4999");
    const [one, two] = screen.getAllByLabelText("Item code");
    await waitFor(() => {
      type(one!, "ENZ-SS27-PACE-TEE-EMBER-M");
      type(two!, gtin);
      expect(screen.getByText("MRP of items ₹5,798.00")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Bundle BND-SET-A saved."));
    const row = (await bundleRepo.list()).items.find((b) => b.code === "BND-SET-A")!;
    expect(row.skuIds).toEqual(["sku-pace-tee-ember-m", "sku-flex-jogger-sage-m"]);
    first.unmount();

    ui(<BundleForm id={row.id} />);
    type(await screen.findByLabelText("Name"), "Set A2");
    fireEvent.click(screen.getByRole("button", { name: "Save bundle" }));
    await waitFor(async () => expect((await bundleRepo.get(row.id))?.name).toBe("Set A2"));
    expect((await bundleRepo.list()).total).toBe(3);
  });

  it("shows shares, the total and what each store can sell", async () => {
    ui(<BundleDetail id="bnd-run-kit" />);
    const items = await screen.findByRole("table", { name: "Items" });
    expect(within(items).getByText("₹2,154.62")).toBeInTheDocument();
    expect(within(items).getByText("₹2,844.38")).toBeInTheDocument();
    expect(within(items).getByText("₹4,999.00")).toBeInTheDocument();
    const ledger = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const bandra = bundleAvailable((await bundleRepo.get("bnd-run-kit"))!, ledger, "loc-store-bandra");
    expect(bandra).toBeGreaterThan(0);
    const stores = screen.getByRole("table", { name: "Can sell now" });
    await waitFor(() => expect(within(stores).getByRole("row", { name: new RegExp(`Bandra.*\\b${bandra}$`) })).toBeInTheDocument());
  });

  it.each(["usr-priya", "usr-farah"])("gives %s no way to change bundles", async (user) => {
    as(user);
    const list = ui(<BundlesList />);
    await screen.findByText("BND-RUN-KIT");
    expect(screen.queryByRole("link", { name: "New bundle" })).not.toBeInTheDocument();
    list.unmount();
    const detail = ui(<BundleDetail id="bnd-run-kit" />);
    await screen.findByRole("table", { name: "Items" });
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    detail.unmount();
    ui(<BundleForm id="bnd-run-kit" />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
  });
});
