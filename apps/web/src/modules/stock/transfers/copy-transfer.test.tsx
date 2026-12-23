import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { styleRepo } from "../styles/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";
import { TransferForm } from "./transfer-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const SOURCE = "tr-seed-1"; // closed; 10 asked, 8 received
const all = async () => (await transferRepo.list({ pageSize: 10_000 })).items;

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

describe("Copy transfer", () => {
  it("is offered on a closed transfer", async () => {
    renderAs(<TransferDetail id={SOURCE} />, FOUNDER);
    expect(await screen.findByRole("link", { name: "Copy transfer" })).toHaveAttribute("href", `/stock/transfers/new?copy=${SOURCE}`);
  });

  it("fills the places and asked quantities, and writes only on submit", async () => {
    search = `copy=${SOURCE}`;
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByLabelText("Quantity")).toHaveValue(10);
    const before = await all();
    const source = before.find((t) => t.id === SOURCE)!;
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const added = (await all()).filter((t) => !before.some((b) => b.id === t.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ fromLocationId: source.fromLocationId, toLocationId: source.toLocationId, status: "requested", lines: [{ skuId: source.lines[0]!.skuId, qty: 10 }] });
    expect(added[0]!.number).not.toBe(source.number);
    expect(await transferRepo.get(SOURCE)).toEqual(source);
  });

  it("leaves out a style no longer sold and says so", async () => {
    await styleRepo.update("sty-flex-jogger", { status: "discontinued" });
    search = `copy=${SOURCE}`;
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByText("1 item is no longer sold and was left out.")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity")).toHaveValue(null);
  });

  it("opens an empty form for an unknown id", async () => {
    search = "copy=tr-nope";
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByText("We could not find this transfer.")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity")).toHaveValue(null);
  });
});
