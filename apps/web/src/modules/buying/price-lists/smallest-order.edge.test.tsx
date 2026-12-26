// E34.1 edges: "Smallest order" on the rate form and the rate page, with the real permissions.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seed from "@/src/data/seed/buying/price-lists.json";
import { priceListRepo } from "./data";
import { PriceListDetail } from "./price-list-detail";
import { PriceListForm } from "./price-list-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams("") }));

const CARTON = "pl-packcraft-carton"; // seeded with 500
const RIB = "pl-shree-rib-ember"; // seeded with none
const ui = (node: React.ReactNode, user = "usr-aditi") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<AppProviders>{node}</AppProviders>);
};
const settle = () => new Promise((r) => setTimeout(r, 50));
const type = async (id: string, value: string) => {
  ui(<PriceListForm id={id} />);
  fireEvent.change(await screen.findByLabelText("Smallest order"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
};
const shown = async () => (await screen.findByText("Smallest order")).parentElement!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 9, 0, 0) });
  localStorage.clear();
  push.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("smallest order on the form", () => {
  it.each([["0", "0"], ["negative", "-5"], ["text", "five hundred"], ["Indian commas", "1,000"], ["endless", "1e999"]])("refuses %s, marks the field and keeps the stored 500", async (_w, v) => {
    await type(CARTON, v);
    await waitFor(() => expect(screen.getByLabelText("Smallest order")).toHaveAttribute("aria-invalid", "true"));
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect((await priceListRepo.get(CARTON))!.moq).toBe(500);
  });

  it.each([["very large", "999999999", 999999999], ["a decimal with spaces", " 0.5 ", 0.5]])("saves %s exactly", async (_w, v, want) => {
    await type(CARTON, v);
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await priceListRepo.get(CARTON))!.moq).toBe(want);
  });

  it("emptying it removes the smallest order, and the rate page then says None", async () => {
    await type(CARTON, "  ");
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await priceListRepo.get(CARTON))!.moq).toBeUndefined();
    ui(<PriceListDetail id={CARTON} />);
    expect((await screen.findByText("None")).parentElement).toHaveTextContent("Smallest order");
  });
});

it("a price list stored before this story opens, says None and can be given one", async () => {
  const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
  const old = seed.map((r) => ({ ...r, ...stamp, moq: undefined }));
  localStorage.setItem("enzi:v1:price-lists", JSON.stringify(old));
  const { unmount } = ui(<PriceListDetail id={CARTON} />);
  expect(await shown()).toHaveTextContent("None");
  unmount();
  await type(CARTON, "250");
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(await priceListRepo.get(CARTON)).toMatchObject({ moq: 250, rate: 38, leadDays: 7 });
  expect((await priceListRepo.list({ pageSize: 100 })).total).toBe(12);
});

describe("who may set it", () => {
  it.each([["the founder", "usr-sujith"], ["sourcing", "usr-aditi"]])("%s gets the field", async (_w, user) => {
    ui(<PriceListForm id={RIB} />, user);
    expect(await screen.findByLabelText("Smallest order")).toHaveValue("");
  });

  it.each(["usr-kabir", "usr-meera", "usr-farah", "usr-rajesh", "usr-priya", "usr-neha", "usr-anil"])("%s sees it on the rate but cannot change it", async (user) => {
    const { unmount } = ui(<PriceListDetail id={CARTON} />, user);
    expect(await shown()).toHaveTextContent("500");
    expect(screen.queryByRole("link", { name: "Edit rate" })).not.toBeInTheDocument();
    unmount();
    ui(<PriceListForm id={CARTON} />, user);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Smallest order")).not.toBeInTheDocument();
  });
});
