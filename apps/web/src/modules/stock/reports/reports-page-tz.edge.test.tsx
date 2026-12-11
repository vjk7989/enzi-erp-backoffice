import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { ledgerRepo } from "../ledger/data";
import { StockReportsPage } from "./reports-page";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("report=movements"), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/reports" }));

// The register's Date column is the LOCAL day; ENZI works in IST.
const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("movements register at 00:30 IST", () => {
  it("is listed, and exported, under the local day (2 Dec), not the UTC day (1 Dec)", async () => {
    const all = await ledgerRepo.list();
    const seed = all.items[0];
    // 00:30 IST on 2 Dec = 19:00 UTC on 1 Dec. A positive opening at a known place and SKU is always accepted.
    await ledgerRepo.append([
      { at: "2026-12-01T19:00:00.000Z", skuId: seed.skuId, locationId: seed.locationId, state: "ready", ownerId: seed.ownerId, qty: 1, kind: "opening", reason: "edge-0030", by: "test" },
    ]);
    const create = vi.fn((_b: Blob) => "blob:x");
    URL.createObjectURL = create as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderAs(<StockReportsPage />);
    await screen.findByRole("heading", { name: "Movements register", level: 2 });

    setDate("From", "2026-12-01");
    setDate("To", "2026-12-01");
    await waitFor(() => expect(screen.queryByText("edge-0030")).not.toBeInTheDocument());

    setDate("From", "2026-12-02");
    setDate("To", "2026-12-02");
    expect(await screen.findByText("edge-0030")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    const row = (await (create.mock.calls[0][0] as Blob).text()).split("\r\n").find((l) => l.includes("edge-0030"));
    expect(row?.startsWith("2026-12-02,")).toBe(true);
  });
});
