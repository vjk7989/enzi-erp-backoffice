import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { MoveForm } from "./move-form";
import { MovesList, postedMoves } from "./moves-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

const pick = async (label: string, option: RegExp | string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const ledger = async () => (await ledgerRepo.list({ pageSize: 100000 })).items;
const SKU = "sku-flex-jogger-charcoal-m";

describe("MovesList", () => {
  it("lists the posted bin moves from the ledger", async () => {
    renderAs(<MovesList />, "usr-rajesh");
    expect(await screen.findAllByText("(no bin)")).not.toHaveLength(0);
    expect(screen.getByRole("link", { name: "New move" })).toHaveAttribute("href", "/stock/moves/new");
    expect(postedMoves(await ledger()).filter((r) => r.at < "2026-12-11")).toHaveLength(4);
  });
  it("shows a store user only the moves at their own place", async () => {
    renderAs(<MovesList />, "usr-priya");
    expect(await screen.findByText("No stock has been moved between bins yet.")).toBeInTheDocument();
  });
  it("hides New move from sourcing", async () => {
    renderAs(<MovesList />, "usr-aditi");
    await screen.findByRole("heading", { level: 1, name: "Moves within a place" });
    expect(screen.queryByRole("link", { name: "New move" })).not.toBeInTheDocument();
  });
});

describe("MoveForm", () => {
  it("shows available before and after and posts paired movements under one refId", async () => {
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    await pick("From bin", "A-01-01");
    await pick("To bin", "A-01-03");
    await pick("Stock in the from bin", /Flex Jogger · Charcoal · M/);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "5" } });
    expect(await screen.findByText(/A-01-01: 12 before, 7 after · A-01-03: 0 before, 5 after/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move the stock" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/moves"));
    const rows = (await ledger()).filter((m) => m.kind === "bin-move" && m.refType === "bin-move" && m.refId?.startsWith("bm-") && !m.refId.startsWith("bm-seed"));
    expect(rows.map((m) => [m.binId, m.qty])).toEqual([["A-01-01", -5], ["A-01-03", 5]]);
    expect(new Set(rows.map((m) => m.refId)).size).toBe(1);
    expect(onHand(await ledger(), { skuId: SKU, locationId: "loc-bhiwandi", state: "ready" })).toBe(27);
  });

  it("refuses the same bin and writes nothing", async () => {
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    await pick("From bin", "A-01-01");
    await pick("To bin", "A-01-01");
    await pick("Stock in the from bin", /Flex Jogger · Charcoal · M/);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    const total = (await ledger()).length;
    fireEvent.click(screen.getByRole("button", { name: "Move the stock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose two different bins.");
    expect((await ledger()).length).toBe(total);
  });

  it("refuses more than the bin holds", async () => {
    renderAs(<MoveForm />, "usr-rajesh");
    await pick("Place", "Bhiwandi warehouse");
    await pick("From bin", "A-01-01");
    await pick("To bin", "A-01-03");
    await pick("Stock in the from bin", /Flex Jogger · Charcoal · M/);
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "13" } });
    fireEvent.click(screen.getByRole("button", { name: "Move the stock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Not enough stock/);
  });

  it("is read-only for sourcing and tells a store with no bins so", async () => {
    renderAs(<MoveForm />, "usr-aditi");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    renderAs(<MoveForm />, "usr-priya");
    expect(await screen.findByText("No place has bins yet.")).toBeInTheDocument();
    expect(within(document.body).queryByRole("button", { name: "Move the stock" })).not.toBeInTheDocument();
  });
});
