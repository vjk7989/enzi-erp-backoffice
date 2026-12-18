// S-G.2 edges: supplier address and GSTIN on the printed PO, and old supplier data on the PO screens.
import { configure, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/suppliers.json";
import { supplierRepo } from "../suppliers/data";
import { PurchaseOrderPrint } from "./po-print";
import { PurchaseOrderForm } from "./po-form";
import { PO_212, renderAs } from "./test-utils";

let params = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => params,
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  params = new URLSearchParams();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const show = async (id: string) => {
  renderAs(<PurchaseOrderPrint id={id} />);
  await screen.findByRole("heading", { level: 1, name: "Purchase order" });
  return screen.getByRole("heading", { level: 2, name: "Supplier" }).parentElement!;
};

describe("PO print: supplier block", () => {
  it("an Indian supplier prints the full address and a GSTIN line", async () => {
    const block = await show(PO_212);
    expect(block).toHaveTextContent("Plot 14, Sachin GIDC, Surat, Gujarat, 394230, India");
    expect(block).toHaveTextContent("GSTIN 24AAAPS1234C1ZK");
  });

  it("a foreign supplier prints its address and no GSTIN line", async () => {
    const block = await show("po-sg-000001");
    expect(block).toHaveTextContent("Via Roma 12, Biella, 13900, Italy");
    expect(block.textContent).not.toMatch(/GSTIN/);
  });

  it("a foreign address with no PIN or state has no empty commas", async () => {
    const block = await show("po-sg-000005");
    expect(block).toHaveTextContent("Organize Sanayi Bolgesi 5, Bursa, Turkey");
    expect(block.textContent).not.toMatch(/, ,|,,/);
  });

  it("no address and no GSTIN: the country only, never 'undefined'", async () => {
    await supplierRepo.update("sup-shree", { address: undefined, gstin: undefined });
    const block = await show(PO_212);
    expect(block).toHaveTextContent("India");
    expect(block.textContent).not.toMatch(/undefined|GSTIN|Sachin/);
  });

  it("a GSTIN without an address prints the country and the GSTIN", async () => {
    await supplierRepo.update("sup-shree", { address: undefined });
    const block = await show(PO_212);
    expect(block).toHaveTextContent("India");
    expect(block).toHaveTextContent("GSTIN 24AAAPS1234C1ZK");
  });
});

/** The suppliers store as it was before this change: sup-shree with a name-only contact and no new fields. */
const storeOldSupplier = () => {
  const at = "2026-01-01T00:00:00.000Z";
  const rows = seed.map((s) => {
    const { address: _a, gstin: _g, pan: _p, bank: _b, ...old } = s as typeof s & Record<string, unknown>;
    return { ...old, createdAt: at, updatedAt: at };
  });
  const i = rows.findIndex((r) => r.id === "sup-shree");
  rows[i] = { ...rows[i], name: "Shree Old Data", contacts: [{ name: "Old Ravi" }] as never };
  localStorage.setItem("enzi:v2:suppliers", JSON.stringify(rows));
};

describe("old supplier data on PO screens", () => {
  it("the print loads the stored supplier: name, country, contact name, no 'undefined'", async () => {
    storeOldSupplier();
    const block = await show(PO_212);
    expect(block).toHaveTextContent("Shree Old Data");
    expect(block).toHaveTextContent("India");
    expect(block).toHaveTextContent("Old Ravi");
    expect(block.textContent).not.toMatch(/undefined|GSTIN/);
  });

  it("the PO form opens a draft whose supplier is stored the old way", async () => {
    storeOldSupplier();
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    expect(await screen.findByRole("combobox", { name: "Supplier" })).toHaveTextContent("Shree Old Data");
  });
});
