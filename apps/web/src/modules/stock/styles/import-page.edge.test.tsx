import { toast } from "@enzi/ui";
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { downloadCsv } from "../../buying/reports/csv";
import { styleRepo } from "./data";
import { ImportStylesPage } from "./import-page";
import { StylesList } from "./styles-list";

/* Edge cases for E5.3 (Import styles page): rights through can(), template, guide, real apply, storage refusal. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("../../buying/reports/csv", async (real) => ({ ...(await real<object>()), downloadCsv: vi.fn() }));

const FOUNDER = "usr-sujith";
const FINANCE = "usr-farah";
const ui = (node: ReactNode = <ImportStylesPage />) => render(<AppProviders>{node}</AppProviders>);
const as = (id: string) => localStorage.setItem(SESSION_KEY, id);
const pick = async (text: string) =>
  fireEvent.change(await screen.findByLabelText("CSV file"), { target: { files: [new File([text], "styles.csv")] } });
const template = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Download template" }));
  const calls = vi.mocked(downloadCsv).mock.calls;
  return calls.at(-1)!;
};
const chooseDepartment = async (name: string) => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Template for" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name }));
};
const guideRow = (column: string) =>
  within(screen.getByRole("table", { name: "Columns of the styles file" }))
    .getAllByRole("row")
    .find((r) => r.querySelector("td")?.textContent === column)!;

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  localStorage.clear();
  resetAll();
  as(FOUNDER);
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.mocked(downloadCsv).mockClear();
  vi.restoreAllMocks();
});

describe("Import styles page edge cases (E5.3)", () => {
  it("AC7: a user without style.manage (finance, through can) sees the notice and no file field or template", async () => {
    as(FINANCE);
    ui();
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("CSV file")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download template" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to styles" })).toHaveAttribute("href", "/stock/styles");
  });

  it("AC7: the founder gets a real file input", async () => {
    ui();
    expect(await screen.findByLabelText("CSV file")).toHaveAttribute("type", "file");
  });

  it("AC5: the full template is headings only, starts with a BOM, and includes every department's fields", async () => {
    ui();
    const [name, text] = await template();
    expect(name).toBe("styles-template.csv");
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).not.toMatch(/[\r\n]/);
    const headings = text.slice(1).split(",");
    expect(headings.slice(0, 12)).toEqual(["Code", "Name", "Department", "Season", "Colours", "Sizes", "MRP", "Member price", "Cost", "HSN", "Status", "Launch date"]);
    expect(headings).toContain("Sustainability");
    expect(headings).toContain("Fit");
    expect(headings).not.toContain("Inseam in cm"); // a per-SKU field is not a style column
  });

  it("AC5: with an Accessories department the template drops the Apparel-only field and keeps the BOM", async () => {
    ui();
    await chooseDepartment("Accessories · Unisex · Unisex accessories");
    const [, text] = await template();
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).not.toMatch(/[\r\n]/);
    const headings = text.slice(1).split(",");
    expect(headings).not.toContain("Sustainability");
    expect(headings.slice(0, 3)).toEqual(["Code", "Name", "Department"]);
    expect(headings).toContain("Fabric");
  });

  it("AC5: with an Apparel department the template keeps its division field", async () => {
    ui();
    await chooseDepartment("Apparel · Women · Women tops");
    const [, text] = await template();
    expect(text.slice(1).split(",")).toContain("Sustainability");
  });

  it("AC6: the guide lists pick-list values and the save hint", async () => {
    ui();
    await screen.findByRole("table", { name: "Columns of the styles file" });
    expect(guideRow("Fit")).toHaveTextContent("One of: Slim, Regular, Relaxed, Oversized, Compression.");
    expect(guideRow("Sustainability")).toHaveTextContent("One of: Recycled, Organic, None.");
    expect(guideRow("Status")).toHaveTextContent(/active/);
    expect(screen.getByText(/Save as CSV UTF-8; keep HSN as text/)).toBeInTheDocument();
  });

  it("AC6: the guide says whether each column is required, per department when one is chosen", async () => {
    ui();
    await screen.findByRole("table", { name: "Columns of the styles file" });
    expect(guideRow("Code")).toHaveTextContent("Yes");
    expect(guideRow("Member price")).toHaveTextContent(/^Member priceNo/);
    expect(guideRow("Fit")).toHaveTextContent("For some departments");
    expect(guideRow("Sustainability")).toHaveTextContent(/^SustainabilityNo/);
    await chooseDepartment("Accessories · Unisex · Unisex accessories");
    await waitFor(() => expect(guideRow("Fit")).toHaveTextContent(/^FitNo/));
    expect(guideRow("Fabric")).toHaveTextContent(/^FabricYes/);
  });

  it("file-level error: an unknown column is one sentence, no lines, no Apply", async () => {
    ui();
    await pick("Code,Colour\npace-tee,red");
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown column 'Colour'.");
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
  });

  it("line numbers are spreadsheet rows: a repeated code names lines 2 and 3, and Apply stays off", async () => {
    ui();
    await pick("Code,MRP\npace-tee,2999\npace-tee,3099");
    const button = await screen.findByRole("button", { name: /^Apply/ });
    expect(button).toBeDisabled();
    expect(screen.getAllByText("Code pace-tee is used on lines 2 and 3.", { exact: false }).length).toBeGreaterThan(0);
  });

  it("AC3: a real apply toasts the counts, refreshes styles and activity, goes to the list, and the list shows the new MRP", async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const view = ui();
    await pick("Code,MRP\npace-tee,2999");
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/styles"));
    expect(toast).toHaveBeenCalledWith("0 added, 1 changed.");
    const keys = invalidate.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
    expect(keys).toContain(JSON.stringify(["styles"]));
    expect(keys).toContain(JSON.stringify(["activity"]));
    expect((await styleRepo.get("sty-pace-tee"))!.mrp).toBe(2999);
    view.unmount();

    ui(<StylesList />);
    const row = (await screen.findByRole("link", { name: "Pace Tee" })).closest("tr")!;
    expect(within(row).getByText("₹2,999")).toBeInTheDocument();
  });

  it("AC3: storage full on apply shows the refusal, saves nothing and stays on the page with Apply off", async () => {
    vi.spyOn(styleRepo, "saveAll").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    ui();
    await pick("Code,MRP\npace-tee,2999");
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved: this browser's storage is full.");
    expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeDisabled();
    expect(push).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect((await styleRepo.get("sty-pace-tee"))!.mrp).toBe(2499);
  });
});
