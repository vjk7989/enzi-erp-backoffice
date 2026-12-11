import { render, screen } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { SkuDetail } from "./sku-detail";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/stock/sku/view",
}));

const STAMP = "2026-01-01T00:00:00.000Z";
const ID = "sku-pace-tee-ember-s";
const mv = (over: Record<string, unknown>) => ({ id: `mv-ref-${Math.random()}`, at: "2026-12-10T09:00:00.000Z", skuId: ID, locationId: "loc-store-bandra", state: "ready", ownerId: "co-in", qty: 1, kind: "opening", by: "t", createdAt: STAMP, updatedAt: STAMP, ...over });

beforeEach(() => {
  resetAll();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
});

describe("SKU history Ref column", () => {
  it("shows a transfer's TR number as a link to the transfer, and the raw id when the document is missing", async () => {
    localStorage.setItem(
      "enzi:v1:stock-movements",
      JSON.stringify([mv({ id: "mv-a", refType: "transfer", refId: "tr-seed-1" }), mv({ id: "mv-b", refType: "adjustment", refId: "adj-gone" })]),
    );
    render(
      <AppProviders>
        <SkuDetail id={ID} />
      </AppProviders>,
    );
    const link = await screen.findByRole("link", { name: "TR-000001" });
    expect(link).toHaveAttribute("href", "/stock/transfers/view?id=tr-seed-1");
    expect(await screen.findByText("adjustment adj-gone")).toBeInTheDocument();
  });
});
