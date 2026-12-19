import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { AUDIT_KEY, resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { styleRepo } from "../styles/data";
import { StyleDetail } from "../styles/style-detail";
import { StylesList } from "../styles/styles-list";
import { imageRepo, pictureProblem, stylePicture, type ItemImageRow } from "./data";
import { ItemImage } from "./item-image";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/stock/styles", useSearchParams: () => new URLSearchParams() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
const resize = vi.hoisted(() => vi.fn());
vi.mock("./resize", () => ({ resizePicture: resize }));

const IMAGES_KEY = "enzi:v1:item-images";
const MB10 = 10 * 1024 * 1024;
const KB120 = 120 * 1024;
const FULL = "The browser's storage is full, so the picture was not saved. Remove another picture first.";
const WRONG = "Choose a JPEG, PNG or WebP picture.";

const ui = (node: ReactNode, user = "usr-aditi") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<AppProviders>{node}</AppProviders>);
};
const png = (name = "bone.png") => new File(["x"], name, { type: "image/png" });
const dataUrlOfLength = (n: number) => {
  const head = "data:image/jpeg;base64,";
  return head + "A".repeat(n - head.length);
};
const pick = (label: string, file: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
const openPace = async (user?: string) => {
  ui(<StyleDetail id="sty-pace-tee" />, user);
  await screen.findByRole("heading", { name: "Pictures" });
};
const auditLines = () =>
  (localStorage.getItem(AUDIT_KEY) ?? "")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { store: string });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  localStorage.clear();
  resetAll();
  toast.mockClear();
  resize.mockReset().mockResolvedValue("data:image/jpeg;base64,AAAA");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("R6 type and 10 MB checks (pictureProblem)", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])("accepts %s", (type) => {
    expect(pictureProblem({ type, size: 1 })).toBeNull();
  });

  it.each(["image/gif", "image/svg+xml", "text/plain", ""])("refuses %j with the type sentence", (type) => {
    expect(pictureProblem({ type, size: 1 })).toBe(WRONG);
  });

  it("accepts exactly 10 MB and refuses one byte more", () => {
    expect(pictureProblem({ type: "image/png", size: MB10 })).toBeNull();
    expect(pictureProblem({ type: "image/png", size: MB10 + 1 })).toBe("Choose a picture under 10 MB.");
  });
});

describe("R6 120 KB cap after resize", () => {
  it("saves a data URL of exactly 120 KB", async () => {
    resize.mockResolvedValue(dataUrlOfLength(KB120));
    await openPace();
    pick("Picture for Bone", png());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture saved for Bone."));
    expect((await imageRepo.get("img-sty-pace-tee-bone"))?.src).toHaveLength(KB120);
  });

  it("refuses one character over 120 KB and writes nothing", async () => {
    resize.mockResolvedValue(dataUrlOfLength(KB120 + 1));
    await openPace();
    pick("Picture for Bone", png());
    expect(await screen.findByText("This picture is still over 120 KB after resizing. Choose a simpler one.")).toBeInTheDocument();
    expect(await imageRepo.get("img-sty-pace-tee-bone")).toBeUndefined();
    expect(localStorage.getItem(IMAGES_KEY)).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it("a file the resize cannot decode gets the type sentence and writes nothing", async () => {
    resize.mockRejectedValue(new Error("not an image"));
    await openPace();
    pick("Picture for Bone", png("broken.png"));
    expect(await screen.findByText(WRONG)).toBeInTheDocument();
    expect(localStorage.getItem(IMAGES_KEY)).toBeNull();
  });
});

describe("R6 storage full", () => {
  it("refuses only the picture: sentence shows, store unchanged, a style save still works", async () => {
    await openPace();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === IMAGES_KEY) throw new DOMException("full", "QuotaExceededError");
      return real.call(this, key, value);
    });
    pick("Picture for Bone", png());
    expect(await screen.findByText(FULL)).toBeInTheDocument();
    expect(localStorage.getItem(IMAGES_KEY)).toBeNull();
    expect((await imageRepo.list()).total).toBe(4);
    expect(toast).not.toHaveBeenCalled();
    await styleRepo.update("sty-pace-tee", { name: "Pace Tee Two" });
    expect((await styleRepo.get("sty-pace-tee"))?.name).toBe("Pace Tee Two");
  });

  it("a remove that cannot be written shows the sentence and keeps the picture", async () => {
    await openPace();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === IMAGES_KEY) throw new DOMException("full", "QuotaExceededError");
      return real.call(this, key, value);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Remove the Ember picture" }));
    expect(await screen.findByText(FULL)).toBeInTheDocument();
    expect(await imageRepo.get("img-sty-pace-tee-ember")).toBeDefined();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("replace and remove", () => {
  it("replacing a picture keeps one record per (style, colour) under img-<styleId>-<colourCode>", async () => {
    await openPace();
    resize.mockResolvedValueOnce("data:image/jpeg;base64,FIRST");
    pick("Picture for Bone", png("one.png"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture saved for Bone."));
    resize.mockResolvedValueOnce("data:image/jpeg;base64,SECOND");
    pick("Picture for Bone", new File(["y"], "two.webp", { type: "image/webp" }));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    const rows = (await imageRepo.list({ pageSize: 1000 })).items.filter((i) => i.styleId === "sty-pace-tee" && i.colourCode === "bone");
    expect(rows).toEqual([expect.objectContaining({ id: "img-sty-pace-tee-bone", src: "data:image/jpeg;base64,SECOND" })]);
    expect(await screen.findByAltText("Pace Tee in Bone")).toHaveAttribute("src", "data:image/jpeg;base64,SECOND");
  });

  it("replacing the seeded Ember drawing updates it in place", async () => {
    await openPace();
    pick("Picture for Ember", new File(["x"], "e.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture saved for Ember."));
    expect((await imageRepo.list()).total).toBe(4);
    expect((await imageRepo.get("img-sty-pace-tee-ember"))?.src).toBe("data:image/jpeg;base64,AAAA");
  });

  it("removing the Ember picture toasts with the colour name and falls back to No picture", async () => {
    await openPace();
    fireEvent.click(await screen.findByRole("button", { name: "Remove the Ember picture" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture removed for Ember."));
    await waitFor(() => expect(screen.queryByAltText("Pace Tee in Ember")).toBeNull());
    expect(screen.getAllByText("No picture")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Remove the/ })).toBeNull();
    expect(await imageRepo.get("img-sty-pace-tee-ember")).toBeUndefined();
  });
});

describe("ItemImage", () => {
  it("prefixes the base path to a public path", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    render(<ItemImage src="/images/styles/arch-cap-charcoal.svg" swatch="charcoal" alt="Arch Cap" size="sm" />);
    const img = screen.getByAltText("Arch Cap");
    expect(img).toHaveAttribute("src", "/enzi-erp-backoffice/images/styles/arch-cap-charcoal.svg");
    expect(img).toHaveAttribute("width", "32");
  });

  it("leaves a data URL untouched even with a base path", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    render(<ItemImage src="data:image/jpeg;base64,AAAA" swatch="bone" alt="Pace Tee in Bone" size="md" />);
    const img = screen.getByAltText("Pace Tee in Bone");
    expect(img).toHaveAttribute("src", "data:image/jpeg;base64,AAAA");
    expect(img).toHaveAttribute("width", "96");
  });

  it.each([undefined, ""])("with src %j shows an aria-hidden swatch and no img", (src) => {
    const { container } = render(<ItemImage src={src} swatch="sage" alt="Flex Jogger" size="md" />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByAltText("Flex Jogger")).toBeNull();
    expect(container.querySelector('[data-slot="swatch"]')).toHaveAttribute("aria-hidden", "true");
  });
});

describe("stylePicture", () => {
  const row = (colourCode: string): ItemImageRow => ({ id: `img-s-${colourCode}`, createdAt: "", updatedAt: "", styleId: "s", colourCode, src: `/images/${colourCode}.svg` });
  const style = { id: "s", colours: [{ code: "ember" }, { code: "bone" }, { code: "charcoal" }] } as Parameters<typeof stylePicture>[1];

  it("takes the first colour in style order, not in store order", () => {
    expect(stylePicture([row("charcoal"), row("bone")], style)?.colourCode).toBe("bone");
  });

  it("is undefined when no colour has one, or only another style does", () => {
    expect(stylePicture([], style)).toBeUndefined();
    expect(stylePicture([{ ...row("ember"), styleId: "other" }], style)).toBeUndefined();
  });
});

describe("R7 permission", () => {
  it.each([
    ["store", "usr-priya"],
    ["warehouse", "usr-rajesh"],
    ["finance", "usr-farah"],
  ])("a %s user sees the pictures with no file inputs and no remove buttons", async (_role, user) => {
    await openPace(user);
    const card = screen.getByRole("heading", { name: "Pictures" }).closest("[aria-label='Pictures']") as HTMLElement;
    expect(await within(card).findByAltText("Pace Tee in Ember")).toBeInTheDocument();
    expect(card.querySelector("input[type='file']")).toBeNull();
    expect(screen.queryByLabelText(/^Picture for /)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove the .* picture$/ })).toBeNull();
  });

  it("a sourcing user gets one image-only file input per colour", async () => {
    await openPace("usr-aditi");
    for (const name of ["Ember", "Bone", "Charcoal"]) expect(screen.getByLabelText(`Picture for ${name}`)).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
  });
});

describe("audit", () => {
  it("add, replace and remove write no item-images audit line, while a style edit still does", async () => {
    await openPace();
    pick("Picture for Bone", png());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture saved for Bone."));
    pick("Picture for Bone", png("again.png"));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: "Remove the Bone picture" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture removed for Bone."));
    expect(auditLines().filter((l) => l.store === "item-images")).toEqual([]);
    await styleRepo.update("sty-pace-tee", { name: "Pace Tee X" });
    expect(auditLines().some((l) => l.store === "styles")).toBe(true);
  });
});

describe("styles list", () => {
  it("shows thumbnails for the 4 seeded styles outside their links, and swatches for the rest", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    ui(<StylesList />);
    const link = await screen.findByRole("link", { name: "Pace Tee" });
    for (const [name, file] of [
      ["Pace Tee", "pace-tee-ember"],
      ["Shift Hoodie", "shift-hoodie-bone"],
      ["Flex Jogger", "flex-jogger-sage"],
      ["Arch Cap", "arch-cap-charcoal"],
    ]) {
      const img = await screen.findByAltText(name);
      expect(img).toHaveAttribute("src", `/enzi-erp-backoffice/images/styles/${file}.svg`);
      expect(img.closest("a")).toBeNull();
    }
    expect(link).toHaveAccessibleName("Pace Tee");
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("img")).toHaveLength(4);
    expect(table.querySelectorAll('[data-slot="swatch"][aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it("keeps the column headers: Style first, no picture column", async () => {
    ui(<StylesList />);
    await screen.findByRole("link", { name: "Pace Tee" });
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
    expect(headers[0]).toBe("Style");
    for (const h of ["Code", "Division", "Section", "Department", "Category", "Colours", "SKUs", "MRP", "Launch", "Status"]) expect(headers).toContain(h);
    expect(headers.some((h) => /picture|image|photo/i.test(h))).toBe(false);
  });
});
