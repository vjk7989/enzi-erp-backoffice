import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import materials from "@/src/data/seed/materials.json";
import { sampleRepo } from "../samples/data";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const stamp = "2026-01-01T00:00:00.000Z";
const needSample = (ids: string[]) =>
  localStorage.setItem(
    "enzi:v1:materials",
    JSON.stringify(materials.map((m) => ({ ...m, createdAt: stamp, updatedAt: stamp, ...(ids.includes(m.id) ? { needsSample: true } : {}) }))),
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
});
afterEach(() => vi.useRealTimers());

const confirmPo218 = async () => {
  renderAs(<PurchaseOrderDetail id="po-in-000218" />); // sent, Single jersey in Ember
  fireEvent.click(await screen.findByRole("button", { name: "Mark confirmed" }));
  await waitFor(() => expect(toast).toHaveBeenCalled());
  return vi.mocked(toast).mock.calls[0][0] as string;
};

describe("S1.17.1 sample gate: edges", () => {
  it("a sample only the designer has approved does not open the gate", async () => {
    needSample(["mat-jer-ember"]);
    await sampleRepo.update("smp-004", { status: "designer-approved" });
    expect(await confirmPo218()).toMatch(/needs an approved sample/);
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");
  });

  it("an approved sample of a different material does not open the gate", async () => {
    needSample(["mat-jer-ember"]);
    await sampleRepo.update("smp-004", { materialId: "mat-rib-ember" });
    expect(await confirmPo218()).toMatch(/needs an approved sample/);
    expect((await poRepo.get("po-in-000218"))!.status).toBe("sent");
  });

  it("a received (not yet judged) sample does not open the gate", async () => {
    needSample(["mat-jer-ember"]);
    await sampleRepo.update("smp-004", { status: "received" });
    expect(await confirmPo218()).toMatch(/needs an approved sample/);
  });

  it("a material that does not need a sample confirms with no samples at all", async () => {
    needSample([]);
    await sampleRepo.update("smp-004", { status: "rejected" });
    expect(await confirmPo218()).toMatch(/Marked as confirmed/);
    expect((await poRepo.get("po-in-000218"))!.status).toBe("confirmed");
  });
});
