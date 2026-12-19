import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ean13Modules } from "@enzi/domain/product/gtin";
import { toast } from "@enzi/ui";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { CompanyPage } from "@/src/modules/settings/company-page";
import { LabelSheet } from "./label-sheet";

let query = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(query) }));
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

describe("GS1 prefix and bulk assign", () => {
  it("shows the prefix and the in-store note on India only, and refuses bad prefixes", async () => {
    renderAs(<CompanyPage />, FOUNDER);
    expect(await screen.findByText("2000000")).toBeInTheDocument();
    expect(screen.getAllByText(/^In-store only:/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Edit ENZI India" }));
    const box = await screen.findByLabelText("GS1 prefix");
    fireEvent.change(box, { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Use 7 to 10 digits for the GS1 prefix.")).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "20000a0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Use digits only for the GS1 prefix.")).toBeInTheDocument();
  });
  it("gives 228 SKUs a barcode, then says every SKU has one", async () => {
    renderAs(<CompanyPage />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" }));
    expect(await screen.findByText("Every SKU of an active style has a barcode.")).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("228 SKUs got a barcode.");
  });
  it("hides the button from finance", async () => {
    renderAs(<CompanyPage />, "usr-farah");
    await screen.findByText("ENZI India");
    expect(screen.queryByRole("button", { name: /^Give barcodes/ })).toBeNull();
  });
});

describe("EAN-13 SKU labels", () => {
  it("says No barcode yet before the assign", async () => {
    query = "kind=sku&style=sty-pace-tee&copies=1";
    renderAs(<LabelSheet />, "usr-rajesh");
    const list = await screen.findByRole("list", { name: "Labels" });
    expect(within(list).getAllByText("No barcode yet")).toHaveLength(18);
    expect(list.querySelector("svg")).toBeNull();
  });
  it("draws one SVG per SKU after the assign, matching ean13Modules", async () => {
    const first = renderAs(<CompanyPage />, FOUNDER);
    fireEvent.click(await screen.findByRole("button", { name: "Give barcodes to 228 SKUs" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    first.unmount();
    query = "kind=sku&style=sty-pace-tee&copies=1";
    renderAs(<LabelSheet />, "usr-rajesh");
    const list = await screen.findByRole("list", { name: "Labels" });
    expect(within(list).getAllByRole("img", { name: /^Barcode 2000000/ })).toHaveLength(18);
    const svg = within(list).getByRole("img", { name: "Barcode 2000000001166" });
    const widths = [...(svg.querySelector("path")?.getAttribute("d") ?? "").matchAll(/M(\d+) 0h(\d+)/g)];
    const drawn = Array.from({ length: 113 }, (_, i) => (widths.some((m) => i >= 11 + (Number(m[1]) - 11) && i < Number(m[1]) + Number(m[2])) ? "1" : "0"));
    expect(drawn.slice(11, 106).join("")).toBe(ean13Modules("2000000001166"));
    expect(screen.getByText("SKU labels carry an EAN-13 barcode. Bins and cartons print their code as text.")).toBeInTheDocument();
    expect(list.querySelector("span.print\\:hidden")).not.toBeNull();
  });
});
