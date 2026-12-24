import type { PlanLine } from "@enzi/domain/csv";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CsvImport } from "./csv-import";

const line = (n: number, action: PlanLine["action"]): PlanLine => ({ line: n, code: `c${n}`, action, text: action });
const choose = () =>
  fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [new File(["Code\na"], "styles.csv")] } });

describe("CsvImport", () => {
  it("lists bad lines first and keeps Apply off until the file is good", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce({ lines: [line(2, "update"), line(3, "error")] })
      .mockResolvedValueOnce({ lines: [line(2, "update"), line(3, "create")] });
    const apply = vi.fn().mockResolvedValue({ ok: true, created: 1, updated: 1 });
    const onApplied = vi.fn();
    render(<CsvImport check={check} apply={apply} onApplied={onApplied} />);

    choose();
    expect(await screen.findByRole("button", { name: "Apply 1 change" })).toBeDisabled();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("c3");

    choose();
    const button = await screen.findByRole("button", { name: "Apply 2 changes" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("stays on a refusal with the fresh lines and Apply off", async () => {
    const check = vi.fn().mockResolvedValue({ lines: [line(2, "update")] });
    const apply = vi.fn().mockResolvedValue({ ok: false, error: "Nothing was saved: some lines need fixing.", lines: [line(2, "error")] });
    const onApplied = vi.fn();
    render(<CsvImport check={check} apply={apply} onApplied={onApplied} />);
    choose();
    fireEvent.click(await screen.findByRole("button", { name: "Apply 1 change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved");
    expect(screen.getByRole("button", { name: "Apply 0 changes" })).toBeDisabled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("shows why a file cannot be read as one sentence", async () => {
    const check = vi.fn();
    render(<CsvImport check={check} apply={vi.fn()} onApplied={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [new File([""], "empty.csv")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("This file is empty.");
    expect(check).not.toHaveBeenCalled();
  });
});
