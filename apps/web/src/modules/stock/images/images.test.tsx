import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { AUDIT_KEY, resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { StyleDetail } from "../styles/style-detail";
import { StylesList } from "../styles/styles-list";
import { imageRepo } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/styles" }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));
const resize = vi.hoisted(() => vi.fn());
vi.mock("./resize", () => ({ resizePicture: resize }));

const perm = vi.hoisted(() => ({ manage: true }));
vi.mock("@enzi/domain/access", async (orig) => {
  const real = await orig<typeof import("@enzi/domain/access")>();
  return { ...real, can: vi.fn((u: Parameters<typeof real.can>[0], a: string) => (a === "style.manage" ? perm.manage : real.can(u, a))) };
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const pace = () => seed.find((s) => s.code === "pace-tee")!;
const png = (name = "bone.png") => new File(["x"], name, { type: "image/png" });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  resetAll();
  perm.manage = true;
  toast.mockClear();
  resize.mockReset().mockResolvedValue("data:image/jpeg;base64,AAAA");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const openDetail = async () => {
  ui(<StyleDetail id={pace().id} />);
  await screen.findByRole("heading", { name: "Pictures" });
};
const pick = (label: string, file: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });

describe("Item pictures", () => {
  it("loads the 4 seed rows and shows the ember picture with the base path", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/enzi-erp-backoffice");
    await openDetail();
    expect((await imageRepo.list()).total).toBe(4);
    const img = await screen.findByAltText("Pace Tee in Ember");
    expect(img).toHaveAttribute("src", "/enzi-erp-backoffice/images/styles/pace-tee-ember.svg");
    expect(screen.getAllByText("No picture")).toHaveLength(2);
  });

  it("adds a picture for Bone, then removes it", async () => {
    await openDetail();
    pick("Picture for Bone", png());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture saved for Bone."));
    expect(await screen.findByAltText("Pace Tee in Bone")).toHaveAttribute("src", "data:image/jpeg;base64,AAAA");
    fireEvent.click(screen.getByRole("button", { name: "Remove the Bone picture" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Picture removed for Bone."));
    await waitFor(() => expect(screen.queryByAltText("Pace Tee in Bone")).toBeNull());
  });

  it("refuses a text file, an 11 MB file and a big resize result, and writes nothing", async () => {
    await openDetail();
    pick("Picture for Bone", new File(["x"], "a.txt", { type: "text/plain" }));
    expect(await screen.findByText("Choose a JPEG, PNG or WebP picture.")).toBeInTheDocument();
    const big = png();
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    pick("Picture for Bone", big);
    expect(await screen.findByText("Choose a picture under 10 MB.")).toBeInTheDocument();
    resize.mockResolvedValue(`data:image/jpeg;base64,${"A".repeat(121 * 1024)}`);
    pick("Picture for Bone", png());
    expect(await screen.findByText("This picture is still over 120 KB after resizing. Choose a simpler one.")).toBeInTheDocument();
    expect((await imageRepo.list()).total).toBe(4);
    expect(toast).not.toHaveBeenCalled();
  });

  it("says the storage is full when the write throws, and keeps the store", async () => {
    await openDetail();
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    pick("Picture for Bone", png());
    expect(await screen.findByText("The browser's storage is full, so the picture was not saved. Remove another picture first.")).toBeInTheDocument();
    set.mockRestore();
    expect((await imageRepo.list()).total).toBe(4);
  });

  it("shows pictures but no inputs or remove buttons without style.manage", async () => {
    perm.manage = false;
    await openDetail();
    expect(await screen.findByAltText("Pace Tee in Ember")).toBeInTheDocument();
    expect(screen.queryByLabelText("Picture for Bone")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove the/ })).toBeNull();
  });

  it("shows thumbnails for the seeded styles in the list, with the link name unchanged, and writes no audit line", async () => {
    ui(<StylesList />);
    expect(await screen.findByRole("link", { name: "Pace Tee" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("img").length).toBeGreaterThanOrEqual(4));
    expect(screen.getByAltText("Pace Tee")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /^Style/ })).toBeInTheDocument();
    await imageRepo.remove("img-sty-pace-tee-ember");
    expect(window.localStorage.getItem(AUDIT_KEY)).toBeNull();
  });
});
