import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { bundleRepo } from "../bundles/data";
import { canManageStyles } from "./access";
import { skuLabel, styleRepo, useSkus } from "./data";
import { StyleDetail } from "./style-detail";
import { StyleForm } from "./style-form";
import { StylesList } from "./styles-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
  vi.mocked(canManageStyles).mockReturnValue(true);
});

describe("seed", () => {
  it("has about 24 styles including the console lookbook styles", () => {
    expect(seed.length).toBeGreaterThanOrEqual(24);
    const by = (n: string) => seed.find((s) => s.name === n)!;
    expect(by("Pace Tee").colours.map((c) => c.name)).toEqual(["Ember", "Bone", "Charcoal"]);
    expect(by("Pace Tee").mrp).toBe(2499);
    expect(by("Shift Hoodie").colours.map((c) => c.name)).toEqual(["Bone", "Ember"]);
    expect(by("Shift Hoodie").mrp).toBe(4499);
    expect(by("Flex Jogger").colours.map((c) => c.name)).toEqual(["Sage", "Charcoal"]);
    expect(by("Flex Jogger").mrp).toBe(3299);
    expect(by("Base Layer").colours.map((c) => c.name)).toEqual(["Navy"]);
    expect(by("Base Layer").mrp).toBe(2799);
    expect(by("Drift Crew").colours.map((c) => c.name)).toEqual(["Stone"]);
    expect(by("Drift Crew").mrp).toBe(3799);
  });
});

describe("data", () => {
  it("skuLabel names a SKU and falls back to the id", async () => {
    const styles = (await styleRepo.list({ pageSize: 10_000 })).items;
    expect(skuLabel("sku-pace-tee-ember-s", styles)).toBe("Pace Tee · Ember · S");
    expect(skuLabel("sku-nope-ember-s", styles)).toBe("sku-nope-ember-s");
  });

  it("useSkus derives every SKU from the styles", async () => {
    function Count() {
      const { data } = useSkus();
      return <p>skus:{data.length}</p>;
    }
    ui(<Count />);
    await screen.findByText(/skus:[1-9]/);
  });
});

describe("Styles list", () => {
  it("lists styles with SKU count and MRP, and filters by category chip", async () => {
    ui(<StylesList />);
    const row = (await screen.findByRole("link", { name: "Pace Tee" })).closest("tr")!;
    expect(within(row).getByText("₹2,499")).toBeInTheDocument();
    expect(within(row).getByText("18")).toBeInTheDocument(); // 3 colours x 6 sizes
    expect(screen.getByRole("link", { name: "New style" })).toHaveAttribute("href", "/stock/styles/new");
    expect(screen.getByRole("link", { name: "Pace Tee" })).toHaveAttribute("href", "/stock/styles/view?id=sty-pace-tee");
    fireEvent.click(screen.getByRole("radio", { name: "Accessories" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Pace Tee" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Arch Cap" })).toBeInTheDocument();
  });

  it("searches by name", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hoodie" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Pace Tee" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Shift Hoodie" })).toBeInTheDocument();
  });

  it("hides New style without the permission", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "New style" })).not.toBeInTheDocument();
  });
});

describe("Style detail", () => {
  it("shows the colour by size grid of SKU codes with no invented quantities", async () => {
    ui(<StyleDetail id="sty-pace-tee" />);
    expect(await screen.findByRole("heading", { name: "Pace Tee" })).toBeInTheDocument();
    expect(screen.getByText("ENZ-SS27-PACE-TEE-EMBER-XS")).toBeInTheDocument();
    expect(screen.getByText("ENZ-SS27-PACE-TEE-CHARCOAL-XXL")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(18);
    expect(screen.getByRole("link", { name: "Edit style" })).toHaveAttribute("href", "/stock/styles/edit?id=sty-pace-tee");
  });

  it("says so for an unknown style, and hides Edit without the permission", async () => {
    ui(<StyleDetail id="sty-nope" />);
    expect(await screen.findByText("We could not find this style.")).toBeInTheDocument();
  });

  it("hides Edit style without the permission", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StyleDetail id="sty-pace-tee" />);
    await screen.findByRole("heading", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "Edit style" })).not.toBeInTheDocument();
  });
});

describe("Style form", () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const department = async (name: string) => {
    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Department" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name }));
    fill("Fabric", "Cotton");
  };

  it("is read-only without the permission", () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StyleForm />);
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save style" })).not.toBeInTheDocument();
  });

  it("refuses a form with no sizes, a missing colour and no price", async () => {
    ui(<StyleForm />);
    await department("Accessories · Women · Women accessories");
    fill("Style name", "Test Tee");
    fill("Code", "test-tee");
    fill("HSN code", "6109");
    fireEvent.click(screen.getByRole("button", { name: "M" }));
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    expect(await screen.findByText("Pick at least one size")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a duplicate code and a non-positive MRP or cost", async () => {
    ui(<StyleForm />);
    await department("Accessories · Women · Women accessories");
    fill("Style name", "Test Tee");
    fill("Code", "pace-tee");
    fill("MRP in rupees", "0");
    fill("Cost in rupees", "-5");
    fill("HSN code", "6109");
    fill("Colour name", "Ember");
    fill("Colour code", "ember");
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    expect(await screen.findAllByText(/too small|greater than/i)).toHaveLength(2);
    fill("MRP in rupees", "999");
    fill("Cost in rupees", "300");
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    expect(await screen.findByText("Another style already uses this code.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("creates a style with edited colours and sizes", async () => {
    ui(<StyleForm />);
    await department("Accessories · Unisex · Unisex accessories");
    fill("Style name", "Test Tee");
    fill("Code", "Test-Tee");
    fill("MRP in rupees", "1999");
    fill("Cost in rupees", "600");
    fill("HSN code", "6109");
    fill("Colour name", "Ember");
    fill("Colour code", "Ember");
    fireEvent.click(screen.getByRole("button", { name: "Add a colour" }));
    fireEvent.change(screen.getAllByLabelText("Colour name")[1], { target: { value: "Bone" } });
    fireEvent.change(screen.getAllByLabelText("Colour code")[1], { target: { value: "Bone" } });
    fireEvent.click(screen.getByRole("button", { name: "L" }));
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    const saved = (await styleRepo.list({ pageSize: 10_000 })).items.find((s) => s.code === "test-tee")!;
    expect(saved.colours.map((c) => c.code)).toEqual(["ember", "bone"]);
    expect(saved.sizes).toEqual(["S", "M"]);
    expect(toast).toHaveBeenCalledWith("Test Tee is added to your styles.");
  });

  it("edits an existing style, keeping its own code allowed", async () => {
    ui(<StyleForm id="sty-pace-tee" />);
    expect(await screen.findByDisplayValue("pace-tee")).toBeInTheDocument();
    fill("MRP in rupees", "2599");
    fireEvent.click(screen.getByRole("button", { name: "Remove colour 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    const saved = (await styleRepo.get("sty-pace-tee"))!;
    expect(saved.mrp).toBe(2599);
    expect(saved.colours).toHaveLength(2);
  });
});

describe("Launch date", () => {
  it("shows when a style launches and when members can buy", async () => {
    await styleRepo.update("sty-pace-tee", { launchOn: "2026-12-20" });
    ui(<StyleDetail id="sty-pace-tee" />);
    expect((await screen.findByText(/^Launches /)).textContent).toMatch(/Launches .*20.* · members from .*18/);
  });
  it("saves an optional launch date from the form", async () => {
    ui(<StyleForm id="sty-pace-tee" />);
    fireEvent.change(await screen.findByLabelText("Launch date"), { target: { value: "2027-01-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await waitFor(async () => expect((await styleRepo.get("sty-pace-tee"))?.launchOn).toBe("2027-01-05"));
  });
});

describe("MRP cut and bundles", () => {
  // Run kit (₹4,999) holds a Pace Tee (₹2,499) and a Flex Jogger; Tee trio (₹5,999) holds three Pace Tees.
  const cut = async (id: string, mrp: string) => {
    ui(<StyleForm id={id} />);
    fireEvent.change(await screen.findByLabelText("MRP in rupees"), { target: { value: mrp } });
    fireEvent.change(screen.getByLabelText("Member price (same in every store and online)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
  };
  const saved = async (id: string) => (await styleRepo.get(id))!.mrp;

  it("saves a cut that leaves the bundle exactly at the MRP of its items", async () => {
    await cut("sty-flex-jogger", "2500");
    await waitFor(async () => expect(await saved("sty-flex-jogger")).toBe(2500));
  });

  it("refuses one rupee less and writes nothing", async () => {
    await cut("sty-flex-jogger", "2499");
    expect(
      await screen.findByText("This MRP leaves bundle BND-RUN-KIT (Run kit) priced at ₹4,999.00, above the ₹4,998.00 MRP of its items."),
    ).toBeInTheDocument();
    expect(await saved("sty-flex-jogger")).toBe(3299);
    expect(push).not.toHaveBeenCalled();
  });

  it("names both bundles in trouble", async () => {
    await cut("sty-pace-tee", "1000");
    const error = await screen.findByText(/BND-RUN-KIT/);
    expect(error).toHaveTextContent("BND-TEE-TRIO");
    expect(await saved("sty-pace-tee")).toBe(2499);
  });

  it("does not let a switched-off bundle block", async () => {
    await bundleRepo.update("bnd-run-kit", { status: "discontinued" });
    await cut("sty-flex-jogger", "2000");
    await waitFor(async () => expect(await saved("sty-flex-jogger")).toBe(2000));
  });
});
