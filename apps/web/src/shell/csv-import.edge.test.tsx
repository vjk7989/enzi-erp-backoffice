import type { CsvTable, PlanLine } from "@enzi/domain/csv";
import { toast } from "@enzi/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import type { Mock } from "vitest";
import { CsvImport } from "./csv-import";

type Check = ComponentProps<typeof CsvImport>["check"];
type Apply = ComponentProps<typeof CsvImport>["apply"];

/* Edge cases for E5.3 (CsvImport): reader errors, counts, bad lines first, Apply gating, double click, refusals, re-choosing. */

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const line = (n: number, action: PlanLine["action"], code = `c${n}`): PlanLine => ({ line: n, code, action, text: `${action} ${code}` });
const csv = (text: string, name = "styles.csv") => new File([text], name, { type: "text/csv" });
const GOOD = "Code,MRP\na,1\nb,2";
const pick = (file: File) => fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [file] } });
/** The four counts as "label=value", in screen order. */
const counts = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-slot=fact-cell]")].map((c) => `${c.querySelector("dt")!.textContent}=${c.querySelector("dd")!.textContent}`);
const applyButton = () => screen.getByRole("button", { name: /^Apply / });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

const setup = (check: Mock<Check>, apply: Mock<Apply> = vi.fn<Apply>(), onApplied = vi.fn()) => {
  const view = render(<CsvImport check={check} apply={apply} onApplied={onApplied} />);
  return { ...view, check, apply, onApplied };
};

beforeEach(() => vi.mocked(toast).mockClear());

describe("CsvImport edge cases (E5.3)", () => {
  it("AC7: the file field is a file input that accepts CSV; nothing else shows before a file", () => {
    const { container } = setup(vi.fn<Check>());
    const input = screen.getByLabelText("CSV file");
    expect(input).toHaveAttribute("type", "file");
    expect(input.getAttribute("accept")).toContain(".csv");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
    expect(counts(container)).toEqual([]);
  });

  it("empty: an empty file shows the reader's one sentence, no table, no Apply, no check", async () => {
    const { check } = setup(vi.fn<Check>());
    pick(csv(""));
    expect(await screen.findByRole("alert")).toHaveTextContent("This file is empty.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it("reader error: a semicolon file says so in one sentence, no table, no Apply", async () => {
    const { check } = setup(vi.fn<Check>());
    pick(csv("Code;MRP\na;1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This file is separated by semicolons. Save it as a comma-separated CSV and try again.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it("file-level plan error: check's sentence shows, no table, no Apply", async () => {
    setup(vi.fn<Check>().mockResolvedValue({ error: "Unknown column 'Colour'. Remove it, or check the field list in Settings." }));
    pick(csv(GOOD));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown column 'Colour'.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Apply/ })).toBeNull();
  });

  it("error path: a check that throws gives a calm sentence, not a crash", async () => {
    setup(vi.fn<Check>().mockRejectedValue(new Error("boom")));
    pick(csv(GOOD));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not check this file. Try again.");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("line numbers: check gets spreadsheet rows, the heading being row 1", async () => {
    const { check } = setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create"), line(3, "create")] }));
    pick(csv(GOOD));
    await screen.findByRole("button", { name: "Apply 2 changes" });
    const table = check.mock.calls[0]![0] as CsvTable;
    expect(table.headings).toEqual(["Code", "MRP"]);
    expect(table.rows.map((r) => r.line)).toEqual([2, 3]);
  });

  it("AC2 boundary: only 'No change' lines → counts 0/0/n/0 and Apply 0 changes is off", async () => {
    const { container } = setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "unchanged"), line(3, "unchanged")] }));
    pick(csv(GOOD));
    expect(await screen.findByRole("button", { name: "Apply 0 changes" })).toBeDisabled();
    expect(counts(container)).toEqual(["New=0", "Changed=0", "No change=2", "To fix=0"]);
  });

  it("AC1/AC2: one bad line among good ones comes first, is counted, and keeps Apply off", async () => {
    const { container } = setup(
      vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create"), line(3, "update"), line(4, "unchanged"), line(5, "error", "bad-one")] }),
    );
    pick(csv(GOOD));
    expect(await screen.findByRole("button", { name: "Apply 2 changes" })).toBeDisabled();
    expect(counts(container)).toEqual(["New=1", "Changed=1", "No change=1", "To fix=1"]);
    const [, first, ...rest] = screen.getAllByRole("row");
    expect(first).toHaveTextContent("bad-one");
    expect(within(first!).getByText("To fix")).toBeInTheDocument();
    expect(rest.map((r) => r.textContent)).not.toContainEqual(expect.stringContaining("bad-one"));
  });

  it("AC2 boundary: exactly one change reads 'Apply 1 change' and is on", async () => {
    setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "update"), line(3, "unchanged")] }));
    pick(csv(GOOD));
    expect(await screen.findByRole("button", { name: "Apply 1 change" })).toBeEnabled();
  });

  it("AC2/AC3: a double click while saving applies once; toast gives the counts; onApplied runs once", async () => {
    const save = deferred<{ ok: true; created: number; updated: number }>();
    const { apply, onApplied } = setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create"), line(3, "update")] }), vi.fn<Apply>(() => save.promise));
    pick(csv(GOOD));
    const button = await screen.findByRole("button", { name: "Apply 2 changes" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.doubleClick(button);
    save.resolve({ ok: true, created: 1, updated: 1 });
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("1 added, 1 changed.");
    expect(applyButton()).toBeDisabled();
  });

  it("AC3: a refusal with fresh lines stays on the page, shows them, and keeps Apply off", async () => {
    const { apply, onApplied } = setup(
      vi.fn<Check>().mockResolvedValue({ lines: [line(2, "update", "pace-tee")] }),
      vi.fn<Apply>().mockResolvedValue({ ok: false, error: "Nothing was saved: some lines need fixing.", lines: [line(2, "error", "pace-tee"), line(3, "create")] }),
    );
    pick(csv(GOOD));
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved: some lines need fixing.");
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("pace-tee");
    expect(within(screen.getAllByRole("row")[1]!).getByText("To fix")).toBeInTheDocument();
    expect(applyButton()).toBeDisabled();
    fireEvent.click(applyButton());
    expect(apply).toHaveBeenCalledTimes(1);
    expect(onApplied).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("AC3: a refusal with no fresh lines (storage full) keeps the old lines and Apply stays off", async () => {
    const { onApplied } = setup(
      vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create", "new-tee")] }),
      vi.fn<Apply>().mockResolvedValue({ ok: false, error: "Nothing was saved: this browser's storage is full." }),
    );
    pick(csv(GOOD));
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved: this browser's storage is full.");
    expect(screen.getByText("new-tee")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeDisabled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("error path: an apply that throws shows a sentence and keeps the user on the page", async () => {
    const { onApplied } = setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create")] }), vi.fn<Apply>().mockRejectedValue(new Error("disk")));
    pick(csv(GOOD));
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong while saving. Choose the file again to check it.");
    expect(applyButton()).toBeDisabled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("AC3/AC4: after a refusal, choosing the same File object again re-runs check and turns Apply back on", async () => {
    const file = csv(GOOD);
    const { check } = setup(
      vi.fn<Check>().mockResolvedValueOnce({ lines: [line(2, "create")] }).mockResolvedValueOnce({ lines: [line(2, "create")] }),
      vi.fn<Apply>().mockResolvedValue({ ok: false, error: "Nothing was saved: this browser's storage is full." }),
    );
    pick(file);
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    await screen.findByRole("alert");
    pick(file);
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeEnabled());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC4: the input is cleared after each choice, so the same file fires again", async () => {
    const file = csv(GOOD);
    const { check } = setup(vi.fn<Check>().mockResolvedValue({ lines: [line(2, "create")] }));
    pick(file);
    await screen.findByRole("button", { name: "Apply 1 change" });
    expect((screen.getByLabelText("CSV file") as HTMLInputElement).value).toBe("");
    pick(file);
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
  });

  it("AC4: a second file replaces the counts, the lines and the file name", async () => {
    const { container } = setup(
      vi
        .fn<Check>()
        .mockResolvedValueOnce({ lines: [line(2, "create", "first-a"), line(3, "create", "first-b")] })
        .mockResolvedValueOnce({ lines: [line(2, "update", "second-a")] }),
    );
    pick(csv(GOOD, "one.csv"));
    await screen.findByRole("button", { name: "Apply 2 changes" });
    pick(csv(GOOD, "two.csv"));
    await screen.findByRole("button", { name: "Apply 1 change" });
    expect(counts(container)).toEqual(["New=0", "Changed=1", "No change=0", "To fix=0"]);
    expect(screen.queryByText("first-a")).toBeNull();
    expect(screen.getByText("second-a")).toBeInTheDocument();
    expect(screen.getByText(/two\.csv/)).toBeInTheDocument();
    expect(screen.queryByText(/one\.csv/)).toBeNull();
  });

  it("AC4 race: a slow check of an earlier file does not overwrite the newer file's result", async () => {
    const slow = deferred<{ lines: PlanLine[] }>();
    setup(
      vi
        .fn<Check>()
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce({ lines: [line(2, "update", "newer")] }),
    );
    pick(csv(GOOD, "old.csv"));
    pick(csv(GOOD, "new.csv"));
    await screen.findByText("newer");
    slow.resolve({ lines: [line(2, "create", "older"), line(3, "create", "older-2")] });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("older")).toBeNull();
    expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeEnabled();
  });

  it("empty choice: cancelling the picker (no file) does nothing", () => {
    const { check } = setup(vi.fn<Check>());
    fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [] } });
    expect(check).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
