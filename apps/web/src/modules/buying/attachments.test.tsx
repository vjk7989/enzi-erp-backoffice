import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { toast } from "@enzi/ui";
import type { Attachment } from "@enzi/domain/procurement/attachment";
import { Attachments } from "./attachments";

function Host({ canEdit, initial = [] }: { canEdit: boolean; initial?: Attachment[] }) {
  const [items, setItems] = useState<Attachment[]>(initial);
  return <Attachments items={items} canEdit={canEdit} by="Aditi" onChange={setItems} />;
}
const input = () => screen.getByLabelText("Add a file") as HTMLInputElement;
const add = (file: File) => fireEvent.change(input(), { target: { files: [file] } });

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

describe("Attachments", () => {
  it("keeps a small image as a data URL with a view link", async () => {
    render(<Host canEdit />);
    add(new File(["abc"], "swatch.png", { type: "image/png" }));
    expect(await screen.findByText("swatch.png")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View" }).getAttribute("href")).toMatch(/^data:image\/png/);
    expect(screen.queryByText(/Only the file details are kept/)).not.toBeInTheDocument();
  });

  it("keeps only the details of a large file or another type", async () => {
    render(<Host canEdit />);
    add(new File([new Uint8Array(300 * 1024 + 1)], "big.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("big.pdf")).toBeInTheDocument();
    expect(screen.getByText("Only the file details are kept in this demo")).toBeInTheDocument();
    add(new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText("notes.txt")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View" })).not.toBeInTheDocument();
  });

  it("removes a file", async () => {
    render(<Host canEdit />);
    add(new File(["abc"], "a.pdf", { type: "application/pdf" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove a.pdf" }));
    await waitFor(() => expect(screen.queryByText("a.pdf")).not.toBeInTheDocument());
  });

  it("read-only: lists files without add or remove", () => {
    render(<Host canEdit={false} initial={[{ id: "1", name: "po.pdf", sizeBytes: 2048, type: "application/pdf", dataUrl: "data:application/pdf;base64,QQ==", addedBy: "Aditi", addedAt: "2026-12-01T00:00:00Z" }]} />);
    expect(screen.getByText("po.pdf")).toBeInTheDocument();
    expect(screen.getByText(/2 KB/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Add a file")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
  });
});

describe("Attachments save failure", () => {
  it("shows an error toast and keeps the list unchanged", async () => {
    const onChange = vi.fn().mockRejectedValue(new Error("nope"));
    render(<Attachments items={[]} canEdit by="Aditi" onChange={onChange} />);
    add(new File(["abc"], "a.png", { type: "image/png" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That did not save. Try again."));
    expect(screen.queryByText("a.png")).not.toBeInTheDocument();
  });
  it("an SVG keeps only its details", async () => {
    render(<Host canEdit />);
    add(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }));
    expect(await screen.findByText("x.svg")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View" })).not.toBeInTheDocument();
  });
});
