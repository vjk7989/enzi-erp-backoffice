// S3.2.7 edges: the member price input on the style form, the detail fact and the seed.
import { formatINR } from "@enzi/ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { styleRepo } from "./data";
import { StyleDetail } from "./style-detail";
import { StyleForm } from "./style-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/stock/styles" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const perm = vi.hoisted(() => ({ manage: true }));
vi.mock("@enzi/domain/access", async (orig) => {
  const real = await orig<typeof import("@enzi/domain/access")>();
  return { ...real, can: vi.fn((u: Parameters<typeof real.can>[0], a: string) => (a === "style.manage" ? perm.manage : real.can(u, a))) };
});

const LABEL = "Member price (same in every store and online)";
const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save style" }));
const setMember = (v: string) => fireEvent.change(screen.getByLabelText(LABEL), { target: { value: v } });
const settle = () => new Promise((r) => setTimeout(r, 50));
const factValue = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling;

beforeEach(() => {
  resetAll();
  push.mockClear();
  perm.manage = true;
});

describe("seed member prices (raw JSON)", () => {
  it("has exactly the 4 agreed member prices, each below its MRP", () => {
    const priced = seed.filter((s) => "memberPrice" in s) as { id: string; mrp: number; memberPrice: number }[];
    expect(Object.fromEntries(priced.map((s) => [s.id, s.memberPrice]))).toEqual({
      "sty-pace-tee": 2299,
      "sty-shift-hoodie": 3999,
      "sty-form-legging": 2699,
      "sty-flex-jogger": 2999,
    });
    for (const s of priced) expect(s.memberPrice).toBeLessThan(s.mrp);
  });
});

describe("style form member price", () => {
  it("prefills the seeded member price and leaves it empty when none is set", async () => {
    const { unmount } = ui(<StyleForm id="sty-pace-tee" />);
    await screen.findByDisplayValue("pace-tee");
    expect(screen.getByLabelText(LABEL)).toHaveValue("2299");
    unmount();
    ui(<StyleForm id="sty-base-layer" />);
    await screen.findByDisplayValue("base-layer");
    expect(screen.getByLabelText(LABEL)).toHaveValue("");
  });

  it("refuses a member price equal to the MRP: alert, not saved, stays on the form", async () => {
    ui(<StyleForm id="sty-base-layer" />);
    await screen.findByDisplayValue("base-layer");
    setMember("2799");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(/member price/i);
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-base-layer"))!.memberPrice).toBeUndefined();
  });

  it("refuses a member price above the MRP", async () => {
    ui(<StyleForm id="sty-base-layer" />);
    await screen.findByDisplayValue("base-layer");
    setMember("2800");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(/member price/i);
    expect(push).not.toHaveBeenCalled();
  });

  it("accepts one paisa below the MRP (boundary)", async () => {
    ui(<StyleForm id="sty-base-layer" />);
    await screen.findByDisplayValue("base-layer");
    setMember("2798.99");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await styleRepo.get("sty-base-layer"))!.memberPrice).toBe(2798.99);
  });

  it.each(["0", "-5", "abc"])("refuses %j and saves nothing", async (v) => {
    ui(<StyleForm id="sty-base-layer" />);
    await screen.findByDisplayValue("base-layer");
    setMember(v);
    save();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-base-layer"))!.memberPrice).toBeUndefined();
  });

  it("is optional: clearing a seeded member price removes it", async () => {
    ui(<StyleForm id="sty-pace-tee" />);
    await screen.findByDisplayValue("pace-tee");
    setMember("   ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await styleRepo.get("sty-pace-tee"))!.memberPrice).toBeUndefined();
  });

  it("changes a seeded member price", async () => {
    ui(<StyleForm id="sty-shift-hoodie" />);
    await screen.findByDisplayValue("shift-hoodie");
    setMember("3899");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await styleRepo.get("sty-shift-hoodie"))!.memberPrice).toBe(3899);
  });

  it.each([undefined, "sty-pace-tee"])("a read-only role sees no member price input (id %j)", async (id) => {
    perm.manage = false;
    ui(<StyleForm id={id} />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText(LABEL)).toBeNull();
  });
});

describe("style detail member price", () => {
  it("shows the seeded member price", async () => {
    ui(<StyleDetail id="sty-pace-tee" />);
    await screen.findByRole("heading", { name: "Pace Tee" });
    expect(factValue("Member price")).toHaveTextContent(formatINR(2299));
  });

  it('shows "None" when the style has no member price', async () => {
    ui(<StyleDetail id="sty-base-layer" />);
    await screen.findByRole("heading", { name: "Base Layer" });
    expect(factValue("Member price")).toHaveTextContent(/^None$/);
  });

  it("a read-only role still sees the member price fact", async () => {
    perm.manage = false;
    ui(<StyleDetail id="sty-form-legging" />);
    await screen.findByRole("heading", { name: "Form Legging" });
    expect(factValue("Member price")).toHaveTextContent(formatINR(2699));
    expect(screen.queryByRole("link", { name: "Edit style" })).toBeNull();
  });
});
