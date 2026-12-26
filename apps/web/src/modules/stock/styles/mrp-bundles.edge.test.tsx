// E38.5 edges: cutting an MRP on the style form when active bundles hold the style.
// Written from the diff and docs/bmad/epics/e38-leftovers.md, E38.5.
import type { Style } from "@enzi/domain/product/style";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { bundleRepo } from "../bundles/data";
import { ALL, styleRepo } from "./data";
import { StyleForm } from "./style-form";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));
vi.mock("./access", () => ({ canManageStyles: () => true }));

// Seed: Run kit ₹4,999 = tee ₹2,499 + jogger ₹3,299. Tee trio ₹5,999 = three tees.
const TEE = "sty-pace-tee";
const JOGGER = "sty-flex-jogger";
const RUN = "bnd-run-kit";
const TRIO = "bnd-tee-trio";
const sentence = (bundle: string, price: string, mrp: string) =>
  `This MRP leaves bundle ${bundle} priced at ${price}, above the ${mrp} MRP of its items.`;

const mrpInput = () => screen.getByLabelText("MRP in rupees");
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const open = async (props: { id?: string; copyId?: string }) => {
  render(<AppProviders><StyleForm {...props} /></AppProviders>);
  await screen.findByLabelText("MRP in rupees");
  type("Member price (same in every store and online)", "");
};
const save = (mrp?: string) => {
  if (mrp !== undefined) type("MRP in rupees", mrp);
  fireEvent.click(screen.getByRole("button", { name: "Save style" }));
};
const stored = async (id: string) => (await styleRepo.get(id))!;
const expectSaved = async (id: string, mrp: number) => {
  await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
  expect((await stored(id)).mrp).toBe(mrp);
};
const switchOff = (id: string) => bundleRepo.update(id, { status: "discontinued" });

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("E38.5 AC1: the limit", () => {
  it("lets the tee go to ₹1,700, where Run kit equals its items (Tee trio off)", async () => {
    await switchOff(TRIO);
    await open({ id: TEE });
    save("1700");
    await expectSaved(TEE, 1700);
  });

  it.each([["1699", "₹4,998.00"], ["1699.99", "₹4,998.99"]])("refuses the tee at %s with the exact sentence", async (mrp, items) => {
    await switchOff(TRIO);
    await open({ id: TEE });
    save(mrp);
    expect(await screen.findByText(sentence("BND-RUN-KIT (Run kit)", "₹4,999.00", items))).toBeInTheDocument();
    expect((await stored(TEE)).mrp).toBe(2499);
  });

  it("counts all three tees of the trio: ₹1,999.66 is refused, ₹1,999.67 saves", async () => {
    await open({ id: TEE });
    save("1999.66");
    expect(await screen.findByText(sentence("BND-TEE-TRIO (Tee trio)", "₹5,999.00", "₹5,998.98"))).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    save("1999.67");
    await expectSaved(TEE, 1999.67);
    expect(screen.queryByText(/This MRP leaves bundle/)).toBeNull();
  });

  it("writes nothing on refusal: not the other edits, no activity line, no message, no navigation", async () => {
    const before: Style[] = structuredClone((await styleRepo.list(ALL)).items);
    const bundles = structuredClone((await bundleRepo.list(ALL)).items);
    await open({ id: JOGGER });
    type("Style name", "Renamed jogger");
    save("2499");
    await screen.findByText(/This MRP leaves bundle/);
    expect((await styleRepo.list(ALL)).items).toEqual(before);
    expect((await bundleRepo.list(ALL)).items).toEqual(bundles);
    expect((await activityRepo.list(ALL)).items).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(mrpInput()).toHaveValue("2499");
    expect(screen.getByLabelText("Style name")).toHaveValue("Renamed jogger");
  });
});

describe("E38.5 AC2: saves as before", () => {
  it.each([["raise", "3300"], ["same MRP", "3299"]])("a %s saves even when the bundle is already broken", async (_, mrp) => {
    await bundleRepo.update(RUN, { price: 9000 });
    await open({ id: JOGGER });
    save(mrp);
    await expectSaved(JOGGER, Number(mrp));
  });

  it("a style in no bundle takes a deep cut while an unrelated bundle is broken", async () => {
    await bundleRepo.update(RUN, { price: 9000 });
    await open({ id: "sty-base-layer" });
    save("1");
    await expectSaved("sty-base-layer", 1);
  });

  it("a new style copied from the tee may start far below the tee's MRP", async () => {
    await open({ copyId: TEE });
    type("Code", "budget-tee");
    save("100");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await styleRepo.list(ALL)).items.find((s) => s.code === "budget-tee")?.mrp).toBe(100);
    expect((await stored(TEE)).mrp).toBe(2499);
  });
});

describe("E38.5 AC3 and AC5: which bundles count", () => {
  it("saves the deepest cut when both bundles are switched off", async () => {
    await switchOff(RUN);
    await switchOff(TRIO);
    await open({ id: TEE });
    save("1");
    await expectSaved(TEE, 1);
  });

  it("shows both full sentences under the MRP field", async () => {
    await open({ id: TEE });
    save("1000");
    const error = await screen.findByText(/BND-RUN-KIT/);
    expect(error).toHaveTextContent(sentence("BND-RUN-KIT (Run kit)", "₹4,999.00", "₹4,299.00"));
    expect(error).toHaveTextContent(sentence("BND-TEE-TRIO (Tee trio)", "₹5,999.00", "₹3,000.00"));
    expect(mrpInput()).toBeInvalid();
    expect(mrpInput()).toHaveAccessibleDescription(error.textContent!);
  });
});

describe("E38.5: another tab changed something while the form was open", () => {
  it("uses the other item's new MRP", async () => {
    await open({ id: TEE });
    await styleRepo.update(JOGGER, { mrp: 2600, memberPrice: undefined });
    // ₹2,000 + ₹2,600; with the old jogger MRP this would pass. The trio stays fine at ₹6,000.
    save("2000");
    expect(await screen.findByText(sentence("BND-RUN-KIT (Run kit)", "₹4,999.00", "₹4,600.00"))).toBeInTheDocument();
    expect((await stored(TEE)).mrp).toBe(2499);
  });

  it("uses the bundle's new price and its new state", async () => {
    await open({ id: JOGGER });
    await bundleRepo.update(RUN, { price: 5500 });
    save("3000");
    expect(await screen.findByText(sentence("BND-RUN-KIT (Run kit)", "₹5,500.00", "₹5,499.00"))).toBeInTheDocument();
    await switchOff(RUN);
    save();
    await expectSaved(JOGGER, 3000);
  });

  it("refuses an untouched old MRP that would undo a raise a bundle now needs", async () => {
    await open({ id: JOGGER });
    await styleRepo.update(JOGGER, { mrp: 4000 });
    await bundleRepo.update(RUN, { price: 6400 });
    save();
    expect(await screen.findByText(sentence("BND-RUN-KIT (Run kit)", "₹6,400.00", "₹5,798.00"))).toBeInTheDocument();
    expect((await stored(JOGGER)).mrp).toBe(4000);
  });

  it("treats a value above the stored MRP as a raise, although the form opened with a higher one", async () => {
    await open({ id: JOGGER });
    await styleRepo.update(JOGGER, { mrp: 2000, memberPrice: undefined });
    save("2400");
    await expectSaved(JOGGER, 2400);
  });
});
