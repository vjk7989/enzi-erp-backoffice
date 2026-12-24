import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { locationRepo } from "@/src/modules/buying/masters";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { styleRepo } from "../styles/data";
import { transferRepo } from "./data";
import { TransferDetail } from "./transfer-detail";
import { TransferForm } from "./transfer-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/stock/transfers",
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const FOUNDER = "usr-sujith";
const EVERYTHING = { pageSize: 100_000 };
const transfers = async () => (await transferRepo.list(EVERYTHING)).items;
const ledger = async () => (await ledgerRepo.list(EVERYTHING)).items;
const qtys = () => screen.getAllByLabelText("Quantity").map((i) => (i as HTMLInputElement).value);
const LEFT_OUT = /no longer sold and (was|were) left out/;

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
});

describe("Copy transfer: who sees it and when (AC1)", () => {
  it.each([
    ["tr-seed-1", "TR-000001", "closed"],
    ["tr-seed-2", "TR-000002", "received-short"],
    ["tr-seed-3", "TR-000003", "dispatched"],
    ["tr-seed-4", "TR-000004", "requested"],
  ])("is offered on %s (%s, %s)", async (id, number) => {
    renderAs(<TransferDetail id={id} />, FOUNDER);
    await screen.findByRole("heading", { level: 1, name: number });
    expect(screen.getByRole("link", { name: "Copy transfer" })).toHaveAttribute("href", `/stock/transfers/new?copy=${id}`);
  });

  it("is offered on a cancelled transfer, and the copy still fills the form", async () => {
    await transferRepo.update("tr-seed-4", { status: "cancelled" });
    const { unmount } = renderAs(<TransferDetail id="tr-seed-4" />, FOUNDER);
    await screen.findByRole("heading", { level: 1, name: "TR-000004" });
    expect(screen.getByRole("link", { name: "Copy transfer" })).toBeInTheDocument();
    unmount();
    search = "copy=tr-seed-4";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["15", "10"]);
  });

  it.each([
    ["usr-sujith", "founder"],
    ["usr-aditi", "sourcing"],
    ["usr-rajesh", "warehouse"],
    ["usr-priya", "store"],
  ])("%s (%s) with transfer.request sees Copy transfer", async (user) => {
    renderAs(<TransferDetail id="tr-seed-1" />, user);
    await screen.findByRole("heading", { level: 1, name: "TR-000001" });
    expect(screen.getByRole("link", { name: "Copy transfer" })).toBeInTheDocument();
  });

  it.each([
    ["usr-anil", "auditor"],
    ["usr-kabir", "designer"],
    ["usr-farah", "finance"],
    ["usr-neha", "support"],
  ])("%s (%s) without transfer.request gets no Copy transfer", async (user) => {
    renderAs(<TransferDetail id="tr-seed-1" />, user);
    await screen.findByRole("heading", { level: 1, name: "TR-000001" });
    expect(screen.queryByRole("link", { name: "Copy transfer" })).not.toBeInTheDocument();
  });

  it("the copy link escapes an id with URL-special characters", async () => {
    const t = (await transferRepo.get("tr-seed-4"))!;
    await transferRepo.createWithId("tr x&y", { ...t, number: "TR-009999" } as never);
    renderAs(<TransferDetail id="tr x&y" />, FOUNDER);
    await screen.findByRole("heading", { level: 1, name: "TR-009999" });
    expect(screen.getByRole("link", { name: "Copy transfer" })).toHaveAttribute("href", "/stock/transfers/new?copy=tr%20x%26y");
  });
});

describe("Copy transfer: what is copied (AC1, rulings)", () => {
  it("copies the ASKED quantity, not the picked or received quantity", async () => {
    await transferRepo.update("tr-seed-1", { lines: [{ skuId: "sku-flex-jogger-charcoal-m", qty: 10, pickedQty: 7, receivedQty: 5 }] });
    search = "copy=tr-seed-1";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["10"]);
  });

  it("copies every line of a received-short transfer in order, with asked quantities", async () => {
    search = "copy=tr-seed-2"; // asked 12 + 6, received 9 + 6
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(qtys()).toEqual(["12", "6"]);
    expect(screen.getByLabelText("From")).toHaveTextContent("Bhiwandi warehouse");
    expect(screen.getByLabelText("To")).toHaveTextContent("Mumbai Bandra store");
    expect(screen.queryByText(LEFT_OUT)).not.toBeInTheDocument();
  });

  it("an inactive source place is not copied: To falls back to empty for the founder", async () => {
    await locationRepo.update("loc-store-jubilee", { status: "inactive" });
    search = "copy=tr-seed-3";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(screen.getByLabelText("To")).toHaveTextContent("Choose the receiving place");
    expect(screen.getByLabelText("To")).not.toHaveTextContent("Hyderabad Jubilee Hills store");
    expect(screen.getByLabelText("From")).toHaveTextContent("Bhiwandi warehouse");
  });

  it("an inactive sending store is not copied: From falls back to the warehouse", async () => {
    await transferRepo.update("tr-seed-3", { fromLocationId: "loc-store-khan" });
    await locationRepo.update("loc-store-khan", { status: "inactive" });
    search = "copy=tr-seed-3";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(screen.getByLabelText("From")).toHaveTextContent("Bhiwandi warehouse");
    expect(screen.getByLabelText("To")).toHaveTextContent("Hyderabad Jubilee Hills store");
  });
});

describe("Copy transfer: styles no longer sold (AC4)", () => {
  it("two lines left out gives the plural sentence and keeps the rest", async () => {
    await styleRepo.update("sty-pace-tee", { status: "discontinued" });
    search = "copy=tr-seed-5"; // 2 Pace Tee lines + 1 Flex Jogger line (10)
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByText("2 items are no longer sold and were left out.")).toBeInTheDocument();
    expect(qtys()).toEqual(["10"]);
  });

  it("every line left out: one blank line plus the sentence", async () => {
    await styleRepo.update("sty-flex-jogger", { status: "discontinued" });
    search = "copy=tr-seed-3"; // 3 Flex Jogger lines
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByText("3 items are no longer sold and were left out.")).toBeInTheDocument();
    expect(qtys()).toEqual([""]);
    expect(screen.getByLabelText("SKU")).toHaveTextContent("Choose a SKU");
  });
});

describe("Copy transfer: nothing written until submit (AC5)", () => {
  it("opening the copy writes nothing to transfers or the ledger", async () => {
    const tBefore = await transfers();
    const lBefore = await ledger();
    search = "copy=tr-seed-2";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(await transfers()).toEqual(tBefore);
    expect(await ledger()).toEqual(lBefore);
    expect(push).not.toHaveBeenCalled();
  });

  it("submitting a copy of a received-short transfer makes a new requested transfer with a new number; source and ledger unchanged", async () => {
    const source = (await transferRepo.get("tr-seed-2"))!;
    const before = await transfers();
    const lBefore = await ledger();
    search = "copy=tr-seed-2";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const added = (await transfers()).filter((t) => !before.some((b) => b.id === t.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ status: "requested", fromLocationId: source.fromLocationId, toLocationId: source.toLocationId });
    expect(added[0]!.lines.map((l) => [l.skuId, l.qty])).toEqual([
      ["sku-shift-hoodie-bone-m", 12],
      ["sku-shift-hoodie-bone-l", 6],
    ]);
    expect(added[0]!.lines.every((l) => l.pickedQty === undefined && l.receivedQty === undefined)).toBe(true);
    expect(before.map((t) => t.number)).not.toContain(added[0]!.number);
    expect(await transferRepo.get("tr-seed-2")).toEqual(source);
    expect(await ledger()).toEqual(lBefore);
  });

  it("the usual checks still apply: clearing a copied quantity blocks submit", async () => {
    const before = (await transfers()).length;
    search = "copy=tr-seed-1";
    renderAs(<TransferForm />, FOUNDER);
    const [qty] = await screen.findAllByLabelText("Quantity");
    fireEvent.change(qty!, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Request the transfer" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect((await transfers()).length).toBe(before);
  });
});

describe("Copy transfer: unknown id and ?sku= (AC6)", () => {
  it("an unknown id together with ?sku= says so and still prefills the SKU", async () => {
    search = "copy=tr-nope&sku=sku-pace-tee-charcoal-m";
    renderAs(<TransferForm />, FOUNDER);
    expect(await screen.findByText("We could not find this transfer.")).toBeInTheDocument();
    expect(screen.getByLabelText("SKU")).toHaveTextContent("Pace Tee · Charcoal · M");
    expect(qtys()).toEqual([""]);
  });

  it("?sku= alone prefills the SKU with no copy sentence", async () => {
    search = "sku=sku-pace-tee-charcoal-m";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(screen.getByLabelText("SKU")).toHaveTextContent("Pace Tee · Charcoal · M");
    expect(screen.queryByText("We could not find this transfer.")).not.toBeInTheDocument();
    expect(screen.queryByText(LEFT_OUT)).not.toBeInTheDocument();
  });

  it("an empty ?copy= is treated as no copy: plain form, no sentence", async () => {
    search = "copy=";
    renderAs(<TransferForm />, FOUNDER);
    await screen.findAllByLabelText("Quantity");
    expect(screen.queryByText("We could not find this transfer.")).not.toBeInTheDocument();
    expect(qtys()).toEqual([""]);
  });

  it("a user without transfer.request opening a copy link gets the read-only notice, not a form", async () => {
    search = "copy=tr-seed-1";
    renderAs(<TransferForm />, "usr-anil");
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity")).not.toBeInTheDocument();
  });
});
