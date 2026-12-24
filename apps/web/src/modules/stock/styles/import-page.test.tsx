import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { downloadCsv } from "../../buying/reports/csv";
import { canManageStyles } from "./access";
import { styleRepo } from "./data";
import { ImportStylesPage } from "./import-page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));
vi.mock("../../buying/reports/csv", async (real) => ({ ...(await real<object>()), downloadCsv: vi.fn() }));

const ui = () =>
  render(
    <AppProviders>
      <ImportStylesPage />
    </AppProviders>,
  );

beforeEach(() => {
  resetAll();
  push.mockClear();
  vi.mocked(canManageStyles).mockReturnValue(true);
});

describe("Import styles", () => {
  it("imports a file and goes back to the list", async () => {
    ui();
    const [style] = (await styleRepo.list({ pageSize: 100 })).items;
    const file = new File([`Code,MRP\n${style!.code},${style!.mrp + 100}`], "styles.csv");
    fireEvent.change(await screen.findByLabelText("CSV file"), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect((await styleRepo.get(style!.id))!.mrp).toBe(style!.mrp + 100);
  });

  it("downloads the headings with a byte-order mark and explains them", async () => {
    ui();
    fireEvent.click(await screen.findByRole("button", { name: "Download template" }));
    expect(vi.mocked(downloadCsv).mock.calls[0]![1]).toMatch(/^\uFEFFCode,Name,Department,/);
    expect(screen.getByRole("table", { name: "Columns of the styles file" })).toHaveTextContent("Member price");
  });

  it("shows the read-only notice without the right", () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    ui();
    expect(screen.getByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("CSV file")).not.toBeInTheDocument();
  });
});
