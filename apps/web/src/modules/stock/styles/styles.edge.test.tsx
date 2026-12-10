import { STYLE_SIZES, skusOf, type Style } from "@enzi/domain/product/style";
import { can } from "@enzi/domain/access";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { recordHref } from "@/src/shell/links";
import { ReadOnlyNotice } from "../../buying/read-only";
import { styleRepo } from "./data";
import { StyleDetail } from "./style-detail";
import { StyleForm } from "./style-form";
import { StylesList } from "./styles-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/stock/styles" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const perm = vi.hoisted(() => ({ manage: true }));
vi.mock("@enzi/domain/access", async (orig) => {
  const real = await orig<typeof import("@enzi/domain/access")>();
  return { ...real, can: vi.fn((u: Parameters<typeof real.can>[0], a: string) => (a === "style.manage" ? perm.manage : real.can(u, a))) };
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const byCode = (code: string) => ({ ...seed.find((s) => s.code === code)!, createdAt: "x", updatedAt: "x" }) as Style;

beforeEach(() => {
  resetAll();
  push.mockClear();
  perm.manage = true;
});

describe("Styles list edges", () => {
  it("search and category chip combine (Tops + 'hoodie' has nothing)", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.click(screen.getByRole("radio", { name: "Tops" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hoodie" } });
    expect(await screen.findByText("No style matches this filter.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shift Hoodie" })).toBeNull();
  });

  it("search and chip narrow together (Layers + 'hoodie' shows only Shift Hoodie)", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.click(screen.getByRole("radio", { name: "Layers" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hoodie" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Base Layer" })).toBeNull());
    expect(screen.getByRole("link", { name: "Shift Hoodie" })).toBeInTheDocument();
  });

  it("search is case-insensitive and matches the code", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "FLEX-JOG" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Pace Tee" })).toBeNull());
    expect(screen.getByRole("link", { name: "Flex Jogger" })).toBeInTheDocument();
  });

  it("a search with no match shows the empty text", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz-no-such-style" } });
    expect(await screen.findByText("No style matches this filter.")).toBeInTheDocument();
  });

  it("going back to All after a chip shows every style again", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    fireEvent.click(screen.getByRole("radio", { name: "Accessories" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Pace Tee" })).toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(await screen.findByRole("link", { name: "Pace Tee" })).toBeInTheDocument();
  });

  it("every style link is recordHref('styles', id)", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    const shown = seed.filter((s) => screen.queryByRole("link", { name: s.name }));
    expect(shown.length).toBeGreaterThan(0);
    for (const s of shown) expect(screen.getByRole("link", { name: s.name })).toHaveAttribute("href", recordHref("styles", s.id));
  });

  it("a discontinued style is listed as Discontinued", async () => {
    ui(<StylesList />);
    const row = (await screen.findByRole("link", { name: "Classic Tee (2025)" })).closest("tr")!;
    expect(within(row).getByText("Discontinued")).toBeInTheDocument();
  });
});

describe("Style detail edges", () => {
  it.each(["pace-tee", "shift-hoodie", "flex-jogger", "base-layer", "drift-crew", "carry-tote", "grip-socks"])(
    "%s shows every colour × size SKU code and one dash per cell",
    async (code) => {
      const s = byCode(code);
      ui(<StyleDetail id={s.id} />);
      await screen.findByRole("heading", { name: s.name });
      const skus = skusOf(s);
      for (const sku of skus) expect(screen.getByText(sku.code)).toBeInTheDocument();
      expect(screen.getAllByText("—")).toHaveLength(s.colours.length * new Set(s.sizes).size);
      const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim());
      for (const size of STYLE_SIZES) {
        expect(headers.includes(size)).toBe(s.sizes.includes(size));
      }
    },
  );

  it.each(["sty-nope", "pace-tee", "STY-PACE-TEE", "sku-pace-tee-ember-s"])("unknown id %j shows the empty state with a way back", async (id) => {
    ui(<StyleDetail id={id} />);
    expect(await screen.findByText("We could not find this style.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to styles" })).toHaveAttribute("href", "/stock/styles");
    expect(screen.queryByText(/ENZ-SS27-/)).toBeNull();
  });

  it("a created style with a hyphen-rich code shows its grid", async () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = byCode("pace-tee");
    const row = await styleRepo.create({ ...rest, code: "a-b-c-tee", name: "ABC Tee", sizes: ["M"] });
    ui(<StyleDetail id={row.id} />);
    await screen.findByRole("heading", { name: "ABC Tee" });
    expect(screen.getByText("ENZ-SS27-A-B-C-TEE-EMBER-M")).toBeInTheDocument();
  });
});

describe("Style form edges", () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const valid = (over: Record<string, string> = {}) => {
    const v = { "Style name": "Edge Tee", Code: "edge-tee", "MRP in rupees": "1999", "Cost in rupees": "600", "HSN code": "6109", "Colour name": "Ember", "Colour code": "ember", ...over };
    for (const [k, val] of Object.entries(v)) fill(k, val);
    fireEvent.click(screen.getByRole("button", { name: "M" }));
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save style" }));
  const saved = async (code: string) => (await styleRepo.list({ pageSize: 10_000 })).items.find((s) => s.code === code);

  it.each(["PACE-TEE", "Pace-Tee", "  pace-tee  ", "pace-TEE"])("refuses duplicate code %j whatever its case or spaces", async (code) => {
    ui(<StyleForm />);
    valid({ Code: code });
    save();
    expect(await screen.findByText("Another style already uses this code.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses an edit that takes another style's code in another case", async () => {
    ui(<StyleForm id="sty-pace-tee" />);
    await screen.findByDisplayValue("pace-tee");
    fill("Code", "SHIFT-HOODIE");
    save();
    expect(await screen.findByText("Another style already uses this code.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-pace-tee"))!.code).toBe("pace-tee");
  });

  it.each([
    ["MRP in rupees", "0"],
    ["MRP in rupees", "-1"],
    ["MRP in rupees", ""],
    ["MRP in rupees", "abc"],
    ["Cost in rupees", "0"],
    ["Cost in rupees", "-0.01"],
    ["Cost in rupees", ""],
  ])("refuses %s = %j", async (label, value) => {
    ui(<StyleForm />);
    valid({ [label]: value });
    save();
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect(await saved("edge-tee")).toBeUndefined();
  });

  it("accepts the smallest positive MRP and cost", async () => {
    ui(<StyleForm />);
    valid({ "MRP in rupees": "0.01", "Cost in rupees": "0.01" });
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await saved("edge-tee"))!.mrp).toBe(0.01);
  });

  it("needs at least one colour", async () => {
    ui(<StyleForm />);
    valid();
    fireEvent.click(screen.getByRole("button", { name: "Remove colour 1" }));
    save();
    expect(await screen.findByText("Add at least one colour")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("needs at least one size (a size toggled on then off counts as none)", async () => {
    ui(<StyleForm />);
    valid();
    fireEvent.click(screen.getByRole("button", { name: "M" }));
    expect(screen.getByRole("button", { name: "M" })).toHaveAttribute("aria-pressed", "false");
    save();
    expect(await screen.findByText("Pick at least one size")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a colour code with a hyphen", async () => {
    ui(<StyleForm />);
    valid({ "Colour code": "dark-red" });
    save();
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect(await saved("edge-tee")).toBeUndefined();
  });

  it("refuses two colours with the same code in different case", async () => {
    ui(<StyleForm />);
    valid();
    fireEvent.click(screen.getByRole("button", { name: "Add a colour" }));
    fireEvent.change(screen.getAllByLabelText("Colour name")[1], { target: { value: "Ember again" } });
    fireEvent.change(screen.getAllByLabelText("Colour code")[1], { target: { value: "EMBER" } });
    save();
    expect(await screen.findByText("Colour codes must be different")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("normalises style and colour codes to lower case and trims them", async () => {
    ui(<StyleForm />);
    valid({ Code: "  Edge-TEE-2  ", "Colour code": "  EMBER " });
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    const s = (await saved("edge-tee-2"))!;
    expect(s.colours.map((c) => c.code)).toEqual(["ember"]);
    expect(skusOf(s).map((k) => k.id)).toEqual(["sku-edge-tee-2-ember-m"]);
  });
});

describe("read-only for a role without style.manage", () => {
  beforeEach(() => {
    perm.manage = false;
  });

  it.each([undefined, "sty-pace-tee"])("form (id %j) shows the notice with the styles sentence", async (id) => {
    ui(<StyleForm id={id} />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.getByText("Sourcing and the founder keep the styles list.")).toBeInTheDocument();
    expect(screen.queryByText("Sourcing and the founder keep this list.")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to styles" })).toHaveAttribute("href", "/stock/styles");
    expect(screen.queryByRole("button", { name: "Save style" })).toBeNull();
    expect(vi.mocked(can)).toHaveBeenCalledWith(expect.anything(), "style.manage");
  });

  it("list hides New style and detail hides Edit style", async () => {
    const { unmount } = ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "New style" })).toBeNull();
    unmount();
    ui(<StyleDetail id="sty-pace-tee" />);
    await screen.findByRole("heading", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "Edit style" })).toBeNull();
  });

  it("with the permission the form and actions appear", async () => {
    perm.manage = true;
    ui(<StyleForm />);
    expect(screen.getByRole("button", { name: "Save style" })).toBeInTheDocument();
  });

  it("the Buying notice keeps its own sentence by default", () => {
    render(<ReadOnlyNotice back={{ label: "Back", href: "/buying" }} />);
    expect(screen.getByText("Sourcing and the founder keep this list.")).toBeInTheDocument();
  });
});
