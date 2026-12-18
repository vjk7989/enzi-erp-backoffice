import type { Style } from "@enzi/domain/product/style";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import seed from "@/src/data/seed/stock/styles.json";
import { styleRepo } from "./data";
import { StyleDetail } from "./style-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/stock/styles" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const perm = vi.hoisted(() => ({ manage: true }));
vi.mock("@enzi/domain/access", async (orig) => {
  const real = await orig<typeof import("@enzi/domain/access")>();
  return { ...real, can: vi.fn((u: Parameters<typeof real.can>[0], a: string) => (a === "style.manage" ? perm.manage : real.can(u, a))) };
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const pace = () => seed.find((s) => s.code === "pace-tee")!;
const ALT = { name: "With embroidery", stages: [{ name: "cut", mode: "in-house" as const }, { name: "embroidery", mode: "job-work" as const, minutes: 12 }, { name: "stitch", mode: "in-house" as const }] };

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  resetAll();
  perm.manage = true;
});

const open = async (withAlt = false) => {
  if (withAlt) await styleRepo.update(pace().id, { altStages: ALT } as Partial<Style>);
  ui(<StyleDetail id={pace().id} />);
  await screen.findByRole("heading", { name: "Stages" });
};
const stored = async () => (await styleRepo.get(pace().id)) as Style;
const edit = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Edit stage lists" }));
  await screen.findByRole("dialog");
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save stage lists" }));

describe("Style stage lists", () => {
  it("shows the Standard list, and the alternate with job work and minutes", async () => {
    await open(true);
    expect(screen.getByText("Standard: Cut → Stitch → Finish → Pack")).toBeInTheDocument();
    expect(screen.getByText("With embroidery: Cut → Embroidery (job work) · 12 min → Stitch")).toBeInTheDocument();
  });

  it("has no edit button without style.manage", async () => {
    perm.manage = false;
    await open();
    expect(screen.queryByRole("button", { name: "Edit stage lists" })).toBeNull();
  });

  it("saving the unchanged Standard list stores no stages and writes one activity line", async () => {
    await open();
    await edit();
    save();
    await waitFor(async () => expect((await activityRepo.list({ filters: { recordId: pace().id }, pageSize: 100 })).items).toHaveLength(1));
    const lines = (await activityRepo.list({ filters: { recordId: pace().id }, pageSize: 100 })).items;
    expect(lines[0].text).toBe("Changed the stage lists of Pace Tee.");
    expect((await stored()).stages).toBeUndefined();
  });

  it("refuses a duplicate name and saves nothing", async () => {
    await open();
    await edit();
    fireEvent.change(screen.getByLabelText("Stage 2 name"), { target: { value: " CUT " } });
    save();
    expect(await screen.findByText("Cut is in the list twice.")).toBeInTheDocument();
    expect((await stored()).stages).toBeUndefined();
  });

  it("refuses final", async () => {
    await open();
    await edit();
    fireEvent.change(screen.getByLabelText("Stage 4 name"), { target: { value: "final" } });
    save();
    expect(await screen.findByText("final is kept for the final inspection; choose another name.")).toBeInTheDocument();
  });

  it("stores a changed default list with minutes and job work", async () => {
    await open();
    await edit();
    fireEvent.change(screen.getByLabelText("Stage 1 standard minutes"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove stage 4" }));
    save();
    await waitFor(async () => expect((await stored()).stages).toHaveLength(3));
    expect((await stored()).stages![0]).toEqual({ name: "cut", mode: "in-house", minutes: 8 });
  });

  it("removing the alternate list removes altStages", async () => {
    await open(true);
    await edit();
    fireEvent.click(screen.getByRole("checkbox", { name: "Alternate list" }));
    save();
    await waitFor(async () => expect((await stored()).altStages).toBeUndefined());
  });

  it("an alternate list named Standard is refused", async () => {
    await open(true);
    await edit();
    fireEvent.change(screen.getByLabelText("Alternate list name"), { target: { value: "standard" } });
    save();
    expect(await screen.findByText("The alternate list needs a name other than Standard.")).toBeInTheDocument();
    expect((await stored()).altStages?.name).toBe("With embroidery");
  });

  it("disables Add at 10 stages", async () => {
    await open();
    await edit();
    const add = screen.getByRole("button", { name: "Add stage" });
    for (let i = 0; i < 6; i++) fireEvent.click(add);
    expect(add).toBeDisabled();
    expect(screen.getByLabelText("Stage 10 name")).toBeInTheDocument();
  });
});
