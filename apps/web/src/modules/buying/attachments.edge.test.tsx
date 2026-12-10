import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ATTACHMENT_MAX_BYTES, type Attachment } from "@enzi/domain/procurement/attachment";
import { Attachments } from "./attachments";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));
beforeEach(() => vi.mocked(toast).mockClear());

/* Edge cases for SB2.3 attachments: the 300 KB limit, types, empty files, duplicates, many files, read-only. */

const att = (i: number, over: Partial<Attachment> = {}): Attachment => ({ id: `a${i}`, name: `f${i}.pdf`, sizeBytes: 100, type: "application/pdf", addedBy: "Aditi", addedAt: "2026-12-01T00:00:00Z", ...over });

function Host({ canEdit = true, initial = [], spy }: { canEdit?: boolean; initial?: Attachment[]; spy?: (next: Attachment[]) => void }) {
  const [items, setItems] = useState<Attachment[]>(initial);
  return (
    <Attachments
      items={items}
      canEdit={canEdit}
      by="Aditi"
      onChange={(next) => {
        spy?.(next);
        setItems(next);
      }}
    />
  );
}
const add = (file: File) => fireEvent.change(screen.getByLabelText("Add a file"), { target: { files: [file] } });
const bytes = (n: number, name: string, type: string) => new File([new Uint8Array(n)], name, { type });
const NOTE = "Only the file details are kept in this demo";

describe("edge: the 300 KB limit", () => {
  it("exactly 300 KB keeps the file", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(bytes(ATTACHMENT_MAX_BYTES, "exact.png", "image/png"));
    expect(await screen.findByRole("link", { name: "View" })).toHaveAttribute("href", expect.stringMatching(/^data:image\/png;base64,/));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(spy.mock.calls[0][0][0]).toMatchObject({ name: "exact.png", sizeBytes: 307200, type: "image/png" });
    expect(screen.getByText(/300 KB/)).toBeInTheDocument();
  });

  it("300 KB + 1 byte keeps only the details, with the note", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(bytes(ATTACHMENT_MAX_BYTES + 1, "over.png", "image/png"));
    expect(await screen.findByText("over.png")).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View" })).toBeNull();
    expect(spy.mock.calls[0][0][0]).not.toHaveProperty("dataUrl");
    expect(spy.mock.calls[0][0][0].sizeBytes).toBe(307201);
  });
});

describe("edge: file types", () => {
  it("an SVG keeps details only (it can carry script): no data URL, no View link, the note", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], "logo.svg", { type: "image/svg+xml" }));
    expect(await screen.findByText("logo.svg")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View" })).toBeNull();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(spy.mock.calls[0][0][0]).not.toHaveProperty("dataUrl");
  });

  it("an empty type keeps details only and reads 'unknown type'", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(new File(["x"], "mystery", { type: "" }));
    expect(await screen.findByText("mystery")).toBeInTheDocument();
    expect(screen.getByText(/unknown type/)).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(spy.mock.calls[0][0][0]).toMatchObject({ type: "", sizeBytes: 1 });
    expect(spy.mock.calls[0][0][0]).not.toHaveProperty("dataUrl");
  });

  it("a 0-byte PDF is listed as 0 B and keeps a data URL", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(new File([], "empty.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("empty.pdf")).toBeInTheDocument();
    expect(screen.getByText(/^0 B/)).toBeInTheDocument();
    expect(spy.mock.calls[0][0][0].sizeBytes).toBe(0);
    expect(spy.mock.calls[0][0][0].dataUrl).toMatch(/^data:application\/pdf/);
  });

  it("the note goes away when the next file is kept in full", async () => {
    render(<Host />);
    add(new File(["x"], "a.txt", { type: "text/plain" }));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    add(new File(["x"], "b.png", { type: "image/png" }));
    await screen.findByText("b.png");
    await waitFor(() => expect(screen.queryByText(NOTE)).toBeNull());
  });

  it("a markup-looking name is shown as text", async () => {
    render(<Host />);
    add(new File(["x"], "<img src=x onerror=alert(1)>.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("<img src=x onerror=alert(1)>.pdf")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  it("an empty file selection changes nothing", () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    fireEvent.change(screen.getByLabelText("Add a file"), { target: { files: [] } });
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByText("No files attached.")).toBeInTheDocument();
  });
});

describe("edge: duplicates and many files", () => {
  it("the same file twice gives two entries with different ids; removing one keeps the other", async () => {
    const spy = vi.fn();
    render(<Host spy={spy} />);
    add(new File(["a"], "same.pdf", { type: "application/pdf" }));
    await screen.findByText("same.pdf");
    add(new File(["a"], "same.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(screen.getAllByText("same.pdf")).toHaveLength(2));
    const [first, second] = spy.mock.calls[1][0] as Attachment[];
    expect(first.id).not.toBe(second.id);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove same.pdf" })[0]);
    await waitFor(() => expect(screen.getAllByText("same.pdf")).toHaveLength(1));
    expect(spy.mock.calls[2][0].map((a: Attachment) => a.id)).toEqual([second.id]);
  });

  it("40 files are all listed, a new one goes last and nothing is lost", async () => {
    const spy = vi.fn();
    const initial = Array.from({ length: 40 }, (_, i) => att(i));
    render(<Host initial={initial} spy={spy} />);
    expect(within(screen.getByLabelText("Attachments")).getAllByRole("listitem")).toHaveLength(40);
    add(new File(["x"], "new.pdf", { type: "application/pdf" }));
    await screen.findByText("new.pdf");
    const next = spy.mock.calls[0][0] as Attachment[];
    expect(next).toHaveLength(41);
    expect(next.slice(0, 40)).toEqual(initial);
    expect(next[40].name).toBe("new.pdf");
  });

  it("sizes read in B, KB and MB at the boundaries", () => {
    render(<Host canEdit={false} initial={[att(1, { name: "b", sizeBytes: 1023 }), att(2, { name: "k", sizeBytes: 1024 }), att(3, { name: "m", sizeBytes: 1.5 * 1024 * 1024 })]} />);
    const items = within(screen.getByLabelText("Attachments")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("1023 B");
    expect(items[1]).toHaveTextContent("1 KB");
    expect(items[2]).toHaveTextContent("1.5 MB");
  });
});

describe("edge: a failed save", () => {
  const failing = () => vi.fn().mockRejectedValue(new Error("quota"));

  it("adding: an error toast and the list stays as it was", async () => {
    const onChange = failing();
    render(<Attachments items={[att(1)]} canEdit by="Aditi" onChange={onChange} />);
    add(new File(["x"], "new.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That did not save. Try again."));
    expect(screen.queryByText("new.pdf")).toBeNull();
    expect(within(screen.getByLabelText("Attachments")).getAllByRole("listitem")).toHaveLength(1);
  });

  it("removing: an error toast and the file is still listed", async () => {
    const onChange = failing();
    render(<Attachments items={[att(1)]} canEdit by="Aditi" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove f1.pdf" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That did not save. Try again."));
    expect(screen.getByText("f1.pdf")).toBeInTheDocument();
  });

  it("a synchronous throw is caught the same way", async () => {
    render(<Attachments items={[]} canEdit by="Aditi" onChange={() => { throw new Error("x"); }} />);
    add(new File(["x"], "a.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That did not save. Try again."));
    expect(screen.getByText("No files attached.")).toBeInTheDocument();
  });

  it("a successful save shows no error toast", async () => {
    render(<Host />);
    add(new File(["x"], "ok.pdf", { type: "application/pdf" }));
    await screen.findByText("ok.pdf");
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("edge: read-only", () => {
  it("no items at all: the empty line and no controls", () => {
    render(<Attachments items={undefined} canEdit={false} by="x" onChange={vi.fn()} />);
    expect(screen.getByText("No files attached.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Add a file")).toBeNull();
  });

  it("a read-only user can view a kept file but has no Remove, so onChange is never called", () => {
    const onChange = vi.fn();
    render(<Attachments items={[att(1, { dataUrl: "data:application/pdf;base64,QQ==" }), att(2, { name: "x.zip", type: "application/zip" })]} canEdit={false} by="x" onChange={onChange} />);
    expect(screen.getAllByRole("link", { name: "View" })).toHaveLength(1);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
  });
});
