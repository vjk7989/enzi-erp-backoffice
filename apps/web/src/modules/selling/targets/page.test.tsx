import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { SellingOverview } from "../reports/selling-overview";
import { salesTargetRepo } from "./data";
import { SalesTargetsPage } from "./page";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/selling/targets" }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T09:00:00Z") });
  resetAll();
});
afterEach(() => vi.useRealTimers());

const all = async () => (await salesTargetRepo.list({ pageSize: 100 })).items.map((t) => [t.id, t.amount]);
const type = (value: string) => fireEvent.change(screen.getByLabelText("Target for Bandra"), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save targets" }));

describe("Sales targets", () => {
  it("the founder saves, changes and removes one target per place and month", async () => {
    renderAs(<SalesTargetsPage />, "usr-sujith");
    await screen.findByLabelText("Target for Bandra");
    type("500000");
    save();
    await waitFor(async () => expect(await all()).toEqual([["2026-12:BD", 500_000]]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save targets" })).toBeEnabled());
    type("600000");
    save();
    await waitFor(async () => expect(await all()).toEqual([["2026-12:BD", 600_000]]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save targets" })).toBeEnabled());
    type("");
    save();
    await waitFor(async () => expect(await all()).toEqual([]));
  });

  it("reads an amount with commas and refuses more than two decimals", async () => {
    renderAs(<SalesTargetsPage />, "usr-sujith");
    await screen.findByLabelText("Target for Bandra");
    type("0.001");
    save();
    expect(await screen.findByText("Enter an amount above zero.")).toBeInTheDocument();
    expect(await all()).toEqual([]);
    type("5,00,000");
    save();
    await waitFor(async () => expect(await all()).toEqual([["2026-12:BD", 500_000]]));
  });

  it("copies last month into the empty places only", async () => {
    await salesTargetRepo.createWithId("2026-11:BD", { place: "BD", month: "2026-11", amount: 100 });
    await salesTargetRepo.createWithId("2026-11:W", { place: "W", month: "2026-11", amount: 200 });
    await salesTargetRepo.createWithId("2026-12:W", { place: "W", month: "2026-12", amount: 300 });
    renderAs(<SalesTargetsPage />, "usr-sujith");
    fireEvent.click(await screen.findByRole("button", { name: "Copy last month" }));
    expect(screen.getByLabelText("Target for Bandra")).toHaveValue("100");
    expect(screen.getByLabelText("Target for Web")).toHaveValue("300");
  });

  it("others read it without inputs", async () => {
    renderAs(<SalesTargetsPage />, "usr-farah");
    expect(await screen.findByRole("table", { name: "Sales targets by place" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save targets" })).not.toBeInTheDocument();
  });

  it("the overview shows the percent only for a place with a target", async () => {
    await salesTargetRepo.createWithId("2026-12:BD", { place: "BD", month: "2026-12", amount: 500_000 });
    renderAs(<SellingOverview />, "usr-sujith");
    expect(await screen.findByText(/% of December's target/)).toBeInTheDocument();
    expect(screen.getAllByText(/of December's target/)).toHaveLength(1);
  });
});
