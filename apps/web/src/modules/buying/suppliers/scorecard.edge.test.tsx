// E10.4 edges: the supplier scorecard on the suppliers list (Standing column) and the supplier page (3 tiles + standing line).
import { render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { poRepo } from "../purchase-orders/data";
import { SupplierDetail } from "./supplier-detail";
import { SuppliersList } from "./suppliers-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

vi.setConfig({ testTimeout: 20000 });

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 12) });
});
afterEach(() => vi.useRealTimers());

const tile = async (label: string) => (await screen.findByText(label)).closest('[data-slot="kpi-tile"]')!;

/** The Standing cell of a supplier's row, read by the column header's position. */
const standingOf = (name: string) => {
  const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
  const row = screen.getByRole("link", { name }).closest("tr")!;
  return within(row).getAllByRole("cell")[headers.indexOf("Standing")].textContent;
};

describe("edge: suppliers list Standing column (§4.3, AC 6)", () => {
  it("Standing sits right after Status", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers.indexOf("Standing")).toBe(headers.indexOf("Status") + 1);
  });

  it("Shree (7 committed orders, 0 % on time) is Watch; Douro (2 orders) is New", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    await waitFor(() => expect(standingOf("Shree Textiles Surat")).toBe("Watch"));
    expect(standingOf("Fios do Douro")).toBe("New");
  });

  it("a supplier with no orders, or only a pending-approval order, is New", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    await waitFor(() => expect(standingOf("Shree Textiles Surat")).toBe("Watch"));
    expect(standingOf("Shaoxing Lantern Textiles")).toBe("New");
    expect(standingOf("Saigon Stitch Co")).toBe("New");
  });

  it("cancelling Shree's orders down to 2 committed ones turns it New (only committed orders count)", async () => {
    const shree = (await poRepo.list({ pageSize: 500, filters: { supplierId: "sup-shree" } })).items.filter(
      (p) => !["draft", "pending-approval", "cancelled"].includes(p.status),
    );
    for (const p of shree.slice(2)) await poRepo.update(p.id, { status: "cancelled" });
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    await waitFor(() => expect(standingOf("Shree Textiles Surat")).toBe("New"));
  });
});

describe("edge: supplier page scorecard (§4.2, AC 5)", () => {
  it("Shree shows the 3 new tiles and the standing line", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("QC pass rate")).toHaveTextContent("100%");
    expect(await tile("Claims")).toHaveTextContent("7.4%");
    expect(await tile("Lead-time variance")).toHaveTextContent("13 days late");
    expect(await screen.findByText("Standing: Watch — On time in full is 0 %, below 80 %.")).toBeInTheDocument();
  });

  it("the existing tiles keep their values beside the new ones", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    await screen.findByText("QC pass rate");
    expect(await tile("Delivered on time")).toHaveTextContent("0%");
    expect(await tile("Short on quantity")).toHaveTextContent("0%");
    expect(await tile("Spend this year")).toHaveTextContent("₹25.2 L");
  });

  it("a supplier under 3 orders reads New with the R8 sentence", async () => {
    ui(<SupplierDetail id="sup-douro" />);
    expect(await screen.findByText("Standing: New — Fewer than 3 orders so far.")).toBeInTheDocument();
  });

  it("nothing inspected and nothing fully received show a dash, not 0", async () => {
    ui(<SupplierDetail id="sup-valbiella" />);
    expect(await tile("QC pass rate")).toHaveTextContent("–");
    expect(await tile("Lead-time variance")).toHaveTextContent("–");
    expect(await tile("Claims")).toHaveTextContent("21.4%");
  });

  it("a supplier with no committed orders shows the empty sentence, no tiles and no standing line", async () => {
    ui(<SupplierDetail id="sup-saigon" />);
    expect(await screen.findByText("No orders yet with this supplier.")).toBeInTheDocument();
    expect(screen.queryByText("QC pass rate")).toBeNull();
    expect(screen.queryByText(/^Standing:/)).toBeNull();
  });
});
