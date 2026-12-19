import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { priceListRepo } from "../../buying/price-lists/data";
import { TechPackDetail } from "./detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const fact = (label: string) => screen.queryByText(label, { selector: "dt" })?.nextElementSibling?.textContent ?? null;
async function open() {
  localStorage.setItem(SESSION_KEY, "usr-kabir");
  render((<TechPackDetail id="tp-pace-tee-v1" />) as ReactElement, { wrapper: AppProviders });
  await screen.findByRole("heading", { level: 1 });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Cost sheet" }), { button: 0 });
  await screen.findByRole("table", { name: "Cost of materials per garment" });
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => localStorage.clear());

describe("Cost sheet Price block", () => {
  it("shows the defaults and recomputes on input", async () => {
    await open();
    await waitFor(() => expect(fact("Suggested MRP")).toBe("₹1,199.00"));
    expect(fact("Full cost")).toBe("₹278.92");
    expect(fact("GST in MRP")).toBe("5% · ₹57.10");
    expect(fact("Margin at suggested MRP")).toBe("75.6%");
    expect(fact("Margin at current MRP")).toBe("88.3%");
    fireEvent.change(screen.getByLabelText("Job work per garment (₹)"), { target: { value: "6" } });
    await waitFor(() => expect(fact("Suggested MRP")).toBe("₹1,299.00"));
    fireEvent.change(screen.getByLabelText("Target margin %"), { target: { value: "100" } });
    expect(screen.getByText("Enter a margin of 0 to 99 percent.")).toBeInTheDocument();
    expect(fact("Suggested MRP")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a material without a rate shows the sentence and no MRP", async () => {
    await priceListRepo.remove("pl-metro-lbl-care");
    await open();
    await screen.findByText("No suggested MRP until every material has a rate.");
    expect(fact("Suggested MRP")).toBeNull();
  });
});
