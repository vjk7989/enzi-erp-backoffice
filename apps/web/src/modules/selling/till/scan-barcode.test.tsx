import { skusOf, type Style } from "@enzi/domain/product/style";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { StyleDetail } from "@/src/modules/stock/styles/style-detail";
import { sessionRepo } from "./data";
import { TillPage } from "./till-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const PRIYA = "usr-priya";
const BANDRA = "loc-store-bandra";
const PACE = "sty-pace-tee";
const EMBER_S = "sku-pace-tee-ember-s";
const GTIN = "2000000001166";

beforeEach(async () => {
  localStorage.clear();
  const pace = (await styleRepo.get(PACE)) as Style;
  const sku = skusOf(pace).find((k) => k.id === EMBER_S)!;
  expect(sku).toBeDefined();
  await styleRepo.update(PACE, { gtins: { [EMBER_S]: GTIN } } as Partial<Style>);
  await sessionRepo.create({ storeId: BANDRA, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
});

const scan = async (value: string) => {
  fireEvent.change(await screen.findByLabelText("SKU code"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));
};

describe("till scans by barcode", () => {
  it("adds the SKU for its GTIN, code and id; a near GTIN is refused", async () => {
    renderAs(<TillPage />, PRIYA);
    await scan(GTIN);
    expect(await screen.findByText("Pace Tee · Ember · S × 1")).toBeInTheDocument();
    await scan("ENZ-SS27-PACE-TEE-EMBER-S");
    expect(await screen.findByText("Pace Tee · Ember · S × 2")).toBeInTheDocument();
    await scan(EMBER_S);
    expect(await screen.findByText("Pace Tee · Ember · S × 3")).toBeInTheDocument();
    await scan("2000000001167");
    expect(await screen.findByRole("alert")).toHaveTextContent("No item with the code 2000000001167");
  });

  it("shows the ember picture for Pace Tee in Ember and the swatch for Bone", async () => {
    renderAs(<TillPage />, PRIYA);
    fireEvent.click(await screen.findByRole("radio", { name: "Pace Tee" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Ember" }));
    expect(await screen.findByAltText("Pace Tee in Ember")).toHaveAttribute("src", "/images/styles/pace-tee-ember.svg");
    fireEvent.click(screen.getByRole("radio", { name: "Bone" }));
    await waitFor(() => expect(screen.queryByAltText("Pace Tee in Ember")).toBeNull());
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("style detail grid", () => {
  it("shows the GTIN under a SKU code, and No barcode on a style without GTINs", async () => {
    renderAs(<StyleDetail id={PACE} />, "usr-sujith");
    expect(await screen.findByText(GTIN)).toBeInTheDocument();
    expect(screen.getAllByText("No barcode").length).toBeGreaterThan(0);
  });

  it("shows No barcode in every cell of a style without GTINs", async () => {
    renderAs(<StyleDetail id="sty-shift-hoodie" />, "usr-sujith");
    await screen.findByText("ENZ-SS27-SHIFT-HOODIE-BONE-S");
    expect(screen.getAllByText("No barcode").length).toBe(skusOf((await styleRepo.get("sty-shift-hoodie")) as Style).length);
  });
});
