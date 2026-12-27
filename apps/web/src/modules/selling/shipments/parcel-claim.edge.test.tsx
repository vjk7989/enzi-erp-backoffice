// E33.8 edges: a claim raised from a lost parcel (docs/bmad/epics/e33-incoming-shipments.md, R12-R18).
import { SHIPMENT_STATUSES } from "@enzi/domain/sales/shipment";
import { configure, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { claimRepo } from "@/src/modules/money/claims/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { useReturnAction } from "../customer-returns/actions";
import { customerReturnRepo } from "../customer-returns/data";
import { shipmentRepo } from "./repo";
import { ShipmentDetail } from "./shipment-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });
beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 18, 12) });
});
afterEach(() => vi.useRealTimers());

const ALL = { pageSize: 100_000 };
const SUPPORT = "usr-neha";
const PARCEL = "shp-seed-10"; // shipped with Delhivery; invoice MH-W-2627-000010: 3,388.98 + 610.02 IGST = 3,999
const INVOICE = "MH-W-2627-000010";

const claims = async () => (await claimRepo.list(ALL)).items;
const dialog = () => within(screen.getByRole("dialog"));
const save = () => fireEvent.click(dialog().getByRole("button", { name: "Save claim" }));
const value = () => dialog().getByLabelText("Value claimed (INR)");
/** Opens the dialog once the invoice is on the page. */
const openClaim = async (invoice?: string) => {
  if (invoice) await screen.findByRole("link", { name: invoice });
  fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
};
const returnActor = () => {
  localStorage.setItem(SESSION_KEY, SUPPORT);
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  return renderHook(() => useReturnAction(), { wrapper }).result.current;
};

describe("the claim on a lost parcel", () => {
  it("appears once the parcel is marked lost, with the courier and the invoice total with tax; saving it moves no stock", async () => {
    const moves = (await ledgerRepo.list(ALL)).items;
    renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
    fireEvent.change(await screen.findByLabelText("Why the parcel is lost"), { target: { value: "Courier says so" } });
    expect(screen.queryByRole("heading", { name: "Claim" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mark as lost" }));
    await openClaim(INVOICE);
    expect(value()).toHaveValue(3999);
    save();
    save();
    await screen.findByText("CLM-000001");
    expect(await claims()).toMatchObject([
      { source: { type: "parcel", id: PARCEL }, companyId: "co-in", currency: "INR", value: 3999, against: "Delhivery", about: "Parcel SHP-000010 lost by the courier.", status: "open" },
    ]);
    expect((await ledgerRepo.list(ALL)).items).toEqual(moves);
  });

  it.each(["before", "after"] as const)("does not touch the refund, claimed %s it (R18)", async (when) => {
    const act = returnActor();
    const lost = await act({ kind: "lost", shipmentId: PARCEL, reason: "Gone" });
    if (!lost.ok) throw new Error(lost.error);
    const refund = async () => expect(await act({ kind: "refund", id: lost.id })).toMatchObject({ ok: true });
    if (when === "after") await refund();
    renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
    await openClaim(INVOICE);
    expect(value()).toHaveValue(3999);
    save();
    await screen.findByText("CLM-000001");
    if (when === "before") {
      expect((await customerReturnRepo.get(lost.id))!.status).toBe("inspected");
      await refund();
    }
    expect((await customerReturnRepo.get(lost.id))!.status).toBe("refunded");
    expect(await claims()).toMatchObject([{ value: 3999, status: "open" }]);
  });

  it("covers every line of the parcel, and the user may lower the value to the cent", async () => {
    await shipmentRepo.update("shp-seed-01", { status: "lost" }); // two items, invoice total 6,998
    renderAs(<ShipmentDetail id="shp-seed-01" />, SUPPORT);
    await openClaim("MH-W-2627-000001");
    expect(value()).toHaveValue(6998);
    fireEvent.change(value(), { target: { value: "5000.505" } });
    save();
    expect(await dialog().findByRole("alert")).toHaveTextContent("Use at most 2 decimals.");
    fireEvent.change(value(), { target: { value: "5000.5" } });
    await waitFor(() => expect(dialog().getByRole("button", { name: "Save claim" })).toBeEnabled());
    save();
    await screen.findByText("CLM-000001");
    expect(await claims()).toMatchObject([{ value: 5000.5 }]);
  });

  it("without an invoice or courier on file it proposes neither, and saves nothing until they are typed", async () => {
    await shipmentRepo.update(PARCEL, { status: "lost", invoiceId: undefined, carrier: undefined });
    renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
    await openClaim();
    expect(value()).toHaveValue(null);
    expect(dialog().getByLabelText(/^Against/)).toHaveValue("");
    fireEvent.change(dialog().getByLabelText(/^Against/), { target: { value: "DTDC" } });
    save();
    expect(await dialog().findByRole("alert")).toHaveTextContent("Enter an amount above zero.");
    expect(await claims()).toEqual([]);
  });

  it("no other status of a parcel shows the card", async () => {
    // the card reads the claims as soon as it is on the page, before it shows anything
    const read = vi.spyOn(claimRepo, "list");
    for (const status of SHIPMENT_STATUSES.filter((x) => x !== "lost")) {
      await shipmentRepo.update(PARCEL, { status });
      const page = renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
      await screen.findByRole("heading", { level: 1, name: "SHP-000010" });
      expect(screen.queryByRole("heading", { name: "Claim" }), status).toBeNull();
      expect(read, status).not.toHaveBeenCalled();
      page.unmount();
    }
    await shipmentRepo.update(PARCEL, { status: "lost" });
    renderAs(<ShipmentDetail id={PARCEL} />, SUPPORT);
    await screen.findByRole("heading", { name: "Claim" });
    expect(read).toHaveBeenCalled();
  });

  it("rights: warehouse, support and the founder raise it; finance and the founder record the money", async () => {
    await shipmentRepo.update(PARCEL, { status: "lost" });
    const users = ["usr-sujith", "usr-rajesh", SUPPORT, "usr-farah", "usr-aditi", "usr-priya", "usr-anil"];
    const seenBy = async (user: string, text: string) => {
      const page = renderAs(<ShipmentDetail id={PARCEL} />, user);
      await screen.findByText(text);
      const seen = ["Raise a claim", "Record money", "Close without money"].filter((name) => screen.queryByRole("button", { name }) !== null);
      page.unmount();
      return seen;
    };
    for (const user of users) expect(await seenBy(user, "No claim is open."), user).toEqual(["usr-sujith", "usr-rajesh", SUPPORT].includes(user) ? ["Raise a claim"] : []);

    const page = renderAs(<ShipmentDetail id={PARCEL} />, "usr-rajesh");
    await openClaim(INVOICE);
    save();
    await screen.findByText("CLM-000001");
    page.unmount();
    for (const user of users) expect(await seenBy(user, "CLM-000001"), user).toEqual(["usr-sujith", "usr-farah"].includes(user) ? ["Record money", "Close without money"] : []);
  });
});
