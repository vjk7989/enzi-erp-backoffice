import { localToday } from "@enzi/domain/dates";
import { readCsv } from "@enzi/domain/csv";
import { fireEvent, render, screen } from "@testing-library/react";
import { downloadCsv } from "@/src/modules/buying/reports/csv";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { canManageStyles } from "./access";
import { StylesList } from "./styles-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));
vi.mock("@/src/modules/buying/reports/csv", async (orig) => ({ ...(await orig<typeof import("@/src/modules/buying/reports/csv")>()), downloadCsv: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  resetAll();
  vi.mocked(canManageStyles).mockReturnValue(true);
  vi.mocked(downloadCsv).mockClear();
});

const open = async () => {
  render(
    <AppProviders>
      <StylesList />
    </AppProviders>,
  );
  await screen.findByText("Pace Tee");
};
const shownCount = () => Number(screen.getByText(/\d+ of \d+ styles/).textContent!.match(/^(\d+)/)![1]);

describe("style export and import links", () => {
  it("downloads the filtered styles with a byte-order mark", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Accessories" }));
    const n = shownCount();
    fireEvent.click(screen.getByRole("button", { name: `Export ${n} styles` }));
    const [name, text] = vi.mocked(downloadCsv).mock.calls[0]!;
    expect(name).toBe(`styles-${localToday()}.csv`);
    expect(text.startsWith("\uFEFFCode,Name,Department,Season,Colours,Sizes,MRP,Member price,Cost,HSN,Status,Launch date")).toBe(true);
    const table = readCsv(text);
    if ("error" in table) throw new Error(table.error);
    expect(table.rows).toHaveLength(n);
    expect(text).toContain("Arch Cap");
    expect(text).not.toContain("Pace Tee");
    expect(screen.getByRole("link", { name: "Import styles" })).toHaveAttribute("href", "/stock/styles/import");
  });

  it("is off when no style matches", async () => {
    await open();
    fireEvent.click(screen.getByLabelText("Field"));
    fireEvent.click(await screen.findByRole("option", { name: "Fit" }));
    fireEvent.click(screen.getByLabelText("Value"));
    fireEvent.click((await screen.findAllByRole("option")).at(-1)!);
    fireEvent.click(screen.getByRole("radio", { name: "Accessories" }));
    expect(screen.getByRole("button", { name: "Export 0 styles" })).toBeDisabled();
  });

  it("shows neither without style.manage", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    await open();
    expect(screen.queryByRole("link", { name: "Import styles" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Export/ })).not.toBeInTheDocument();
  });
});
