// S3.1.3 edges: the style repository and form with the optional member price.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { styleRepo } from "./data";
import { StyleForm } from "./style-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/stock/styles" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
});

describe("style repository with memberPrice", () => {
  it("seed has member prices on exactly the 4 agreed styles, each below the MRP", async () => {
    const { items } = await styleRepo.list({ pageSize: 10_000 });
    expect(items.length).toBeGreaterThan(0);
    const priced = items.filter((s) => s.memberPrice !== undefined);
    expect(Object.fromEntries(priced.map((s) => [s.id, s.memberPrice]))).toEqual({
      "sty-pace-tee": 2299,
      "sty-shift-hoodie": 3999,
      "sty-form-legging": 2699,
      "sty-flex-jogger": 2999,
    });
    for (const s of priced) expect(s.memberPrice!).toBeLessThan(s.mrp);
  });
  it("accepts a member price below the MRP", async () => {
    const row = await styleRepo.update("sty-pace-tee", { memberPrice: 2199 });
    expect(row.memberPrice).toBe(2199);
  });
  it("refuses a member price equal to the MRP and keeps the stored style", async () => {
    await expect(styleRepo.update("sty-pace-tee", { memberPrice: 2499 })).rejects.toThrow();
    expect((await styleRepo.get("sty-pace-tee"))!.memberPrice).toBe(2299);
    // a style with no seeded member price stays without one
    await expect(styleRepo.update("sty-base-layer", { memberPrice: 2799 })).rejects.toThrow();
    expect((await styleRepo.get("sty-base-layer"))!.memberPrice).toBeUndefined();
  });
  it("refuses lowering the MRP to or below an existing member price", async () => {
    await styleRepo.update("sty-pace-tee", { memberPrice: 2199 });
    await expect(styleRepo.update("sty-pace-tee", { mrp: 2199 })).rejects.toThrow();
    expect((await styleRepo.get("sty-pace-tee"))!.mrp).toBe(2499);
  });
});

describe("style form with memberPrice", () => {
  it("editing other fields keeps an existing member price", async () => {
    await styleRepo.update("sty-pace-tee", { memberPrice: 2199 });
    ui(<StyleForm id="sty-pace-tee" />);
    await screen.findByDisplayValue("pace-tee");
    fireEvent.change(screen.getByLabelText("Style name"), { target: { value: "Pace Tee 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    const s = (await styleRepo.get("sty-pace-tee"))!;
    expect(s.name).toBe("Pace Tee 2");
    expect(s.memberPrice).toBe(2199);
  });
  it("lowering the MRP below the member price is not saved and does not navigate away", async () => {
    await styleRepo.update("sty-pace-tee", { memberPrice: 2199 });
    ui(<StyleForm id="sty-pace-tee" />);
    await screen.findByDisplayValue("pace-tee");
    fireEvent.change(screen.getByLabelText("MRP in rupees"), { target: { value: "1999" } });
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-pace-tee"))!.mrp).toBe(2499);
    // the user is told why (today the repo's ValidationError escapes as an unhandled rejection)
    expect(await screen.findByRole("alert")).toHaveTextContent(/member price/i);
  });
});
