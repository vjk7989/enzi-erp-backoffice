// E7.4: conversion screens - posting, refusals, numbering and permissions.
import { ValidationError } from "@enzi/domain";
import { onHand } from "@enzi/domain/stock/ledger";
import { toast } from "@enzi/ui";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { ConversionDetail } from "./conversion-detail";
import { ConversionForm } from "./conversion-form";
import { ConversionsList } from "./conversions-list";
import { conversionRepo, postConversion, type ConversionDraft } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: { success: vi.fn(), error: vi.fn() } }));

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const BONE = "ENZ-SS27-PACE-TEE-BONE-M";
const draft = (over: Partial<ConversionDraft> = {}): ConversionDraft => ({
  locationId: "loc-bhiwandi",
  from: { skuId: "sku-pace-tee-bone-m", qty: 2 },
  outputs: [{ skuId: "sku-pace-tee-ember-m", qty: 2 }],
  extraCost: 50,
  note: "",
  by: "Farah Khan",
  ...over,
});
const movements = async () => (await ledgerRepo.list(ALL)).items;
const ready = async (skuId: string) => onHand(await movements(), { skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in" });
const records = async () => (await conversionRepo.list(ALL)).items;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fill(qty: string, outputCode: string) {
  renderAs(<ConversionForm />, "usr-farah");
  fireEvent.click(screen.getByRole("combobox", { name: "Place" }));
  fireEvent.click(await screen.findByRole("option", { name: /Bhiwandi/ }));
  type("From item code", BONE);
  type("Quantity", qty);
  type("Item code 1", outputCode);
  type("Quantity 1", qty);
}
const post = () => fireEvent.click(screen.getByRole("button", { name: "Post conversion" }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("conversion screens", () => {
  it("posts 2 Bone M into 2 Ember M with ₹50 and shows it on the detail", async () => {
    const bone = await ready("sku-pace-tee-bone-m");
    const ember = await ready("sku-pace-tee-ember-m");
    await fill("2", "ENZ-SS27-PACE-TEE-EMBER-M");
    await screen.findByText(`Ready here: ${bone}`);
    type("Extra cost (₹)", "50");
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Conversion CNV-000001 posted."));
    expect(await ready("sku-pace-tee-bone-m")).toBe(bone - 2);
    expect(await ready("sku-pace-tee-ember-m")).toBe(ember + 2);
    renderAs(<ConversionDetail id={(await records())[0]!.id} />, "usr-farah");
    const table = await screen.findByRole("table", { name: "Stock moved" });
    await waitFor(() => expect(within(table).getByText("+2")).toBeInTheDocument());
    expect(within(table).getByText("-2")).toBeInTheDocument();
    expect(screen.getByText("Convert")).toBeInTheDocument();
    expect(screen.getByText("₹50.00")).toBeInTheDocument();
    expect(screen.getByText("Waiting for the next Money posting run.")).toBeInTheDocument();
  });

  it("shows a refusal under its field and writes nothing", async () => {
    const before = (await movements()).length;
    await fill("3000", BONE);
    post();
    expect(await screen.findByText(/^Only \d+ Pace Tee · Bone · M are ready at .*Convert at most that\.$/)).toHaveAttribute("id", "cv-qty-error");
    expect(screen.getByText("Pace Tee · Bone · M cannot be made from itself.")).toHaveAttribute("id", "cv-out-0-error");
    expect(await records()).toEqual([]);
    expect((await movements()).length).toBe(before);
  });

  it("refuses a sixth item to make", () => {
    renderAs(<ConversionForm />, "usr-farah");
    const add = screen.getByRole("button", { name: "Add an item to make" });
    for (let i = 0; i < 5; i++) fireEvent.click(add);
    expect(screen.getAllByLabelText(/^Item code/)).toHaveLength(5);
    expect(screen.getByRole("alert")).toHaveTextContent("Split into at most 5 items.");
  });

  it("removes the record when the ledger refuses", async () => {
    const spy = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["Not enough stock."] }));
    await expect(postConversion(draft())).rejects.toThrow();
    expect(await records()).toEqual([]);
    spy.mockRestore();
  });

  it("numbers two posts in a row without a gap", async () => {
    const [a, b] = await Promise.all([postConversion(draft()), postConversion(draft())]);
    expect([a.number, b.number]).toEqual(["CNV-000001", "CNV-000002"]);
  });

  it("gives a warehouse user the list without New conversion, and a read-only form", async () => {
    await postConversion(draft());
    renderAs(<ConversionsList />, "usr-rajesh");
    await screen.findByRole("link", { name: "CNV-000001" });
    expect(screen.queryByRole("link", { name: "New conversion" })).not.toBeInTheDocument();
    renderAs(<ConversionForm />, "usr-rajesh");
    expect(screen.queryByRole("button", { name: "Post conversion" })).not.toBeInTheDocument();
    expect(screen.getByText("Head office converts stock; the warehouse and stores count it.")).toBeInTheDocument();
  });
});
