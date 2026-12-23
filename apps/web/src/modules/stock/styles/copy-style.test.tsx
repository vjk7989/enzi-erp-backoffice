import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { departmentRepo } from "../product-setup/data";
import { canManageStyles } from "./access";
import { styleRepo } from "./data";
import { StyleDetail } from "./style-detail";
import { StyleForm } from "./style-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);
const SOURCE = "sty-pace-tee";

beforeEach(() => {
  resetAll();
  push.mockClear();
  vi.mocked(canManageStyles).mockReturnValue(true);
});

describe("Copy style", () => {
  it("is offered on the detail page to style managers only", async () => {
    const view = ui(<StyleDetail id={SOURCE} />);
    expect(await screen.findByRole("link", { name: "Copy style" })).toHaveAttribute("href", `/stock/styles/new?copy=${SOURCE}`);
    view.unmount();
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui(<StyleDetail id={SOURCE} />);
    await screen.findByRole("heading", { name: "Pace Tee" });
    expect(screen.queryByRole("link", { name: "Copy style" })).not.toBeInTheDocument();
  });

  it("fills the form and saves a new style, leaving the source as it was", async () => {
    const stages = [{ name: "cutting", mode: "in-house" as const }];
    const source = await styleRepo.update(SOURCE, { launchOn: "2027-01-10", status: "discontinued", stages, altStages: { name: "Outside", stages } });
    ui(<StyleForm copyId={SOURCE} />);
    expect(await screen.findByLabelText("Style name")).toHaveValue("Copy of Pace Tee");
    expect(screen.getByLabelText("Code")).toHaveValue("");
    expect(screen.getByLabelText("Launch date")).toHaveValue("");
    expect((await styleRepo.list({ pageSize: 10_000 })).items.filter((s) => s.name === "Copy of Pace Tee")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "pace-tee-two" } });
    fireEvent.click(screen.getByRole("button", { name: "Save style" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));

    const copy = (await styleRepo.list({ pageSize: 10_000 })).items.find((s) => s.code === "pace-tee-two")!;
    const { season, colours, sizes, mrp, cost, hsn, departmentId, altStages } = source;
    expect(copy).toMatchObject({ name: "Copy of Pace Tee", status: "active", season, colours, sizes, mrp, cost, hsn, departmentId, stages, altStages });
    expect(copy.launchOn).toBeUndefined();
    expect(copy.gtins).toBeUndefined();
    expect(copy.skuAttributes).toBeUndefined();
    expect(await styleRepo.get(SOURCE)).toEqual(source);
    const history = (await activityRepo.list({ filters: { recordId: copy.id }, pageSize: 10 })).items;
    expect(history.map((h) => h.text)).toEqual(["Added Copy of Pace Tee, copied from Pace Tee"]);
  });

  it("leaves a retired department blank", async () => {
    const source = (await styleRepo.get(SOURCE))!;
    await departmentRepo.update(source.departmentId!, { status: "retired" });
    ui(<StyleForm copyId={SOURCE} />);
    expect(await screen.findByRole("combobox", { name: "Department" })).toHaveTextContent("Pick a department");
  });

  it("says when the style to copy does not exist", async () => {
    ui(<StyleForm copyId="sty-nope" />);
    expect(await screen.findByText("We could not find this style.")).toBeInTheDocument();
  });
});
