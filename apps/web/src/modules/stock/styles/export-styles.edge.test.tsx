import { readCsv, type CsvTable } from "@enzi/domain/csv";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { downloadCsv } from "@/src/modules/buying/reports/csv";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { canManageStyles } from "./access";
import { styleRepo } from "./data";
import { checkStyleImport } from "./import-data";
import { StylesList } from "./styles-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./access", () => ({ canManageStyles: vi.fn(() => true) }));
vi.mock("@/src/modules/buying/reports/csv", async (orig) => ({ ...(await orig<typeof import("@/src/modules/buying/reports/csv")>()), downloadCsv: vi.fn() }));

const HEADINGS = ["Code", "Name", "Department", "Season", "Colours", "Sizes", "MRP", "Member price", "Cost", "HSN", "Status", "Launch date"];

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  resetAll();
  vi.mocked(canManageStyles).mockReturnValue(true);
  vi.mocked(downloadCsv).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

const caption = () => screen.findByText(/\d+ of \d+ styles/);
const shownCount = () => Number(screen.getByText(/\d+ of \d+ styles/).textContent!.match(/^(\d+)/)![1]);

async function open() {
  render(
    <AppProviders>
      <StylesList />
    </AppProviders>,
  );
  await caption();
  // the product tree loads on its own; the Department select is usable once it is in
  await waitFor(() => expect(screen.getByLabelText("Department")).not.toBeDisabled());
  await waitFor(() => expect(screen.getByRole("button", { name: /^Export \d+ style/ })).not.toBeDisabled());
}
async function pick(label: string, option: string | RegExp) {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
function exported(): { name: string; text: string } {
  expect(downloadCsv).toHaveBeenCalledTimes(1);
  const [name, text] = vi.mocked(downloadCsv).mock.calls[0]!;
  return { name, text };
}
function table(text: string): CsvTable {
  const t = readCsv(text);
  if ("error" in t) throw new Error(t.error);
  return t;
}
const exportButton = () => screen.getByRole("button", { name: /^Export \d+ style/ });

describe("E5.6 export styles: file format", () => {
  it("writes the real bytes EF BB BF first, then the twelve §3.1 headings in order (AC1 byte-order mark)", async () => {
    const real = (await vi.importActual<typeof import("@/src/modules/buying/reports/csv")>("@/src/modules/buying/reports/csv")).downloadCsv;
    let blob: Blob | undefined;
    let file = "";
    const create = vi.fn((b: Blob) => ((blob = b), "blob:x"));
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      file = this.download;
    });
    vi.mocked(downloadCsv).mockImplementation(real);
    await open();
    fireEvent.click(exportButton());
    expect(create).toHaveBeenCalledTimes(1);
    expect(blob!.type).toBe("text/csv;charset=utf-8");
    const bytes = new Uint8Array(
      await new Promise<ArrayBuffer>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as ArrayBuffer);
        r.readAsArrayBuffer(blob!);
      }),
    );
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    expect(text.split("\r\n")[0]!.split(",").slice(0, 12)).toEqual(["\uFEFFCode", ...HEADINGS.slice(1)]);
    expect(file).toMatch(/^styles-\d{4}-\d{2}-\d{2}\.csv$/);
    click.mockRestore();
  });

  it("with no filter, exports every style the caption counts, discontinued included (N = caption)", async () => {
    await open();
    const n = shownCount();
    const total = (await styleRepo.list({ pageSize: 10_000 })).items.length;
    expect(n).toBe(total);
    fireEvent.click(screen.getByRole("button", { name: `Export ${n} styles` }));
    const t = table(exported().text);
    expect(t.rows).toHaveLength(n);
    expect(exported().text).toContain("classic-tee");
  });
});

describe("E5.6 export styles: N follows chips and filters", () => {
  it("a chip plus a department filter: the label N equals the caption and the file holds exactly those rows", async () => {
    // Pulse Tank moves to Bottoms but stays in Men tops, so the chip and the department each remove a style.
    await styleRepo.update("sty-pulse-tank", { category: "bottoms" });
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Tops" }));
    await pick("Department", /Men tops/);
    await waitFor(() => expect(shownCount()).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: "Export 2 styles" }));
    const t = table(exported().text);
    const codeAt = t.headings.findIndex((h) => h.replace("\uFEFF", "") === "Code");
    expect(t.rows.map((r) => r.cells[codeAt]).sort()).toEqual(["classic-tee", "stride-long-sleeve"]);
  });

  it("one style left reads 'Export 1 style' in the singular", async () => {
    await styleRepo.update("sty-drift-crew", { category: "layers" });
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Tops" }));
    await pick("Department", /Unisex tops/);
    const button = await screen.findByRole("button", { name: "Export 1 style" });
    expect(screen.queryByRole("button", { name: "Export 1 styles" })).not.toBeInTheDocument();
    fireEvent.click(button);
    const t = table(exported().text);
    expect(t.rows).toHaveLength(1);
    expect(exported().text).toContain("Pace Tee");
  });

  it("a chip that matches nothing in the chosen department turns the button off and nothing downloads", async () => {
    await open();
    await pick("Department", /Unisex tops/);
    fireEvent.click(screen.getByRole("radio", { name: "Accessories" }));
    const button = await screen.findByRole("button", { name: "Export 0 styles" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(downloadCsv).not.toHaveBeenCalled();
  });

  it("is off while the styles are still loading", () => {
    render(
      <AppProviders>
        <StylesList />
      </AppProviders>,
    );
    expect(exportButton()).toBeDisabled();
  });
});

describe("E5.6 export styles: cell text", () => {
  it("a name with a comma and quotes is written quoted and reads back the same", async () => {
    const name = 'Pace, "Run" Tee';
    await styleRepo.update("sty-pace-tee", { name });
    await open();
    fireEvent.click(exportButton());
    const { text } = exported();
    expect(text).toContain('"Pace, ""Run"" Tee"');
    const t = table(text);
    const nameAt = t.headings.indexOf("Name");
    expect(t.rows.map((r) => r.cells[nameAt])).toContain(name);
  });

  it("formula-like names get a leading apostrophe; ordinary names and numbers do not", async () => {
    await styleRepo.update("sty-pace-tee", { name: "=SUM(A1)" });
    await styleRepo.update("sty-drift-crew", { name: "@Drift" });
    await styleRepo.update("sty-aura-tee", { name: "+Aura" });
    await styleRepo.update("sty-glide-crop-tee", { name: "-Glide" });
    await open();
    fireEvent.click(exportButton());
    const { text } = exported();
    // the raw file carries the guard; readCsv takes it off again, so the names read back unchanged
    for (const cell of ["'=SUM(A1)", "'@Drift", "'+Aura", "'-Glide", ",Warm-up Zip,"]) expect(text).toContain(cell);
    expect(text).not.toContain("'Warm-up Zip");
    expect(text).not.toMatch(/,'\d/);
    const t = table(text);
    const nameAt = t.headings.indexOf("Name");
    expect(t.rows.map((r) => r.cells[nameAt])).toEqual(expect.arrayContaining(["=SUM(A1)", "@Drift", "+Aura", "-Glide"]));
  });
});

describe("E5.6 export styles: round trip", () => {
  it("the exported file, read back and planned against the saved data, is all 'No change'", async () => {
    await open();
    fireEvent.click(exportButton());
    const plan = await checkStyleImport(table(exported().text));
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.lines.length).toBe(shownCount());
    expect(plan.lines.filter((l) => l.action !== "unchanged")).toEqual([]);
    expect(plan.lines.every((l) => l.text === "No change")).toBe(true);
    expect(plan.create).toEqual([]);
    expect(plan.update).toEqual([]);
  });
});

describe("E5.6 export styles: file name", () => {
  it("uses today's local date: 00:30 IST on 1 Jan is still 31 Dec in UTC", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T19:00:00Z") });
    await open();
    fireEvent.click(exportButton());
    expect(exported().name).toBe("styles-2027-01-01.csv");
  });
});

describe("E5.6 import link and rights", () => {
  it("'Import styles' links to /stock/styles/import", async () => {
    await open();
    expect(screen.getByRole("link", { name: "Import styles" })).toHaveAttribute("href", "/stock/styles/import");
  });

  it("without style.manage neither the export button nor the import link shows, and the rights check gets the session user", async () => {
    vi.mocked(canManageStyles).mockReturnValue(false);
    render(
      <AppProviders>
        <StylesList />
      </AppProviders>,
    );
    await caption();
    expect(canManageStyles).toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Import styles" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Export/ })).not.toBeInTheDocument();
  });
});
