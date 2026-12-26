// E32.8 edges: when "Open corrective action" shows on a roll, to whom, and what it fills in. The basics are in rolls.test.tsx.
import type { NewMovement, StockState } from "@enzi/domain/stock/ledger";
import { configure, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { receiptRepo } from "@/src/modules/buying/receipts/data";
import { ledgerRepo } from "../ledger/data";
import { RollDetail } from "./roll-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ROLL = "GRN-000020-01";
const PO = "po-in-000218";
const NAME = { name: "Open corrective action" };

beforeEach(() => localStorage.clear());

/** One roll of 100 m at Bhiwandi; `move` changes what it holds. */
const plant = async () => {
  const receipt = await receiptRepo.create({
    number: "GRN-000020", status: "posted", poId: PO, locationId: "loc-bhiwandi", receivedOn: "2026-12-18", receivedBy: "Test", notes: "", history: [],
    lines: [{ poLineId: `${PO}-l1`, materialId: "mat-jer-ember", uom: "m", qty: 100, qc: "awaiting-inspection", rolls: [{ qty: 100, dyeLot: "DL-1" }] }],
  } as never);
  let hour = 9;
  const move = (state: StockState, qty: number, o: Partial<NewMovement> = {}) =>
    ledgerRepo.append([
      { at: `2026-12-18T${String(hour++).padStart(2, "0")}:00:00.000Z`, by: "Test", skuId: "mat-jer-ember", locationId: "loc-bhiwandi", ownerId: "co-in", lotId: ROLL, state, qty, kind: "state-change", refType: "receipt", refId: receipt.id, ...o },
    ]);
  return move;
};
const show = async (user: string) => {
  const view = renderAs(<RollDetail id={ROLL} />, user);
  await screen.findByRole("heading", { name: `Roll ${ROLL}` });
  return view;
};
const notOffered = async () => {
  await new Promise((done) => setTimeout(done, 300)); // the defect types may load after the roll
  expect(screen.queryByRole("link", NAME)).toBeNull();
};

describe("edge: Open corrective action on a roll (E32.8)", () => {
  it("a held roll without a reason gives its code alone, to those who manage inspections and nobody else", async () => {
    await (await plant())("held", 100, { kind: "opening" });
    const { supplierId } = (await poRepo.get(PO))!;
    for (const user of ["usr-meera", "usr-aditi", "usr-sujith"]) {
      const view = await show(user);
      const href = (await screen.findByRole("link", NAME)).getAttribute("href")!;
      expect(Object.fromEntries(new URLSearchParams(href.split("?")[1])), user).toEqual({ supplier: supplierId, problem: `Roll ${ROLL}`, type: "roll", source: ROLL });
      view.unmount();
    }
    await show("usr-rajesh");
    await notOffered();
  });

  it("E38.11: held for two reasons, the action names the newest", async () => {
    const move = await plant();
    await move("held", 60, { defectTypeId: "def-stain" });
    await move("held", 40, { defectTypeId: "def-weave-fault" });
    await show("usr-meera");
    const link = await screen.findByRole("link", NAME);
    await waitFor(() => expect(new URLSearchParams(link.getAttribute("href")!.split("?")[1]).get("problem")).toBe(`Roll ${ROLL}: Weaving or knitting fault`));
  });

  it("names the reason of the state it is in now, and goes once the roll has left", async () => {
    const move = await plant();
    await move("held", 100, { defectTypeId: "def-stain" });
    await move("held", -100);
    await move("rejected", 100, { defectTypeId: "def-weave-fault" });
    const view = await show("usr-meera");
    const link = await screen.findByRole("link", NAME);
    await waitFor(() => expect(new URLSearchParams(link.getAttribute("href")!.split("?")[1]).get("problem")).toBe(`Roll ${ROLL}: Weaving or knitting fault`));
    view.unmount();
    await move("rejected", -100, { kind: "supplier-return", refType: "return-note", refId: "g" });
    await show("usr-meera");
    await notOffered();
  });
});
