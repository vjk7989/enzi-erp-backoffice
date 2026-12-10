import { act, render, screen } from "@testing-library/react";

import { recordHref } from "./links";
import { RecordRoute } from "./record-route";

// The mocked hook reads `state`; a test can make it suspend by setting `pending`.
const state = vi.hoisted(() => ({ query: "", pending: null as Promise<void> | null }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (state.pending) throw state.pending;
    return new URLSearchParams(state.query);
  },
}));

const renderFn = vi.fn((id: string) => <p data-testid="record">{`[${id}]`}</p>);
const ui = () => <RecordRoute backHref="/buying/invoices" backLabel="Supplier invoices" render={renderFn} />;

beforeEach(() => {
  state.query = "";
  state.pending = null;
  renderFn.mockClear();
});

const expectNoRecord = () => {
  expect(screen.getByText("No record was chosen.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /^Back to supplier invoices$/i })).toHaveAttribute("href", "/buying/invoices");
  expect(renderFn).not.toHaveBeenCalled();
};

describe("RecordRoute edge cases", () => {
  it.each([
    ["no query at all", ""],
    ["an empty id", "id="],
    ["a bare id key", "id"],
    ["only other params", "fromRequisition=req-1"],
    ["a differently cased key", "ID=po-1"],
  ])("shows the empty state for %s", (_what, q) => {
    state.query = q;
    render(ui());
    expectNoRecord();
  });

  it.each([
    ["spaces", "id=%20%20%20"],
    ["plus-encoded spaces", "id=+++"],
    ["a tab and newline", "id=%09%0A"],
  ])("shows the empty state for a whitespace-only id (%s)", (_what, q) => {
    state.query = q;
    render(ui());
    expectNoRecord();
  });

  it.each([
    ["a percent-encoded percent", "a%20b"],
    ["a double-encoded looking id", "%2541"],
    ["a plain percent", "100%"],
    ["unicode", "बिल-००१ café"],
    ["slash, question mark, ampersand, hash", "ST 22/91?x=1&y#z"],
    ["a Windows path", "C:\\inv\\001"],
  ])("passes %s to render exactly, decoded once", (_what, id) => {
    state.query = recordHref("invoices", id).split("?")[1]!;
    render(ui());
    expect(renderFn).toHaveBeenCalledWith(id);
    expect(screen.getByTestId("record")).toHaveTextContent(`[${id}]`, { normalizeWhitespace: false });
    expect(screen.queryByText("No record was chosen.")).toBeNull();
  });

  it("keeps surrounding spaces of a non-blank id as they are", () => {
    state.query = "id=%20po-1%20";
    render(ui());
    expect(renderFn).toHaveBeenCalledWith(" po-1 ");
  });

  it("uses the first id when the param repeats", () => {
    state.query = "id=first&id=second";
    render(ui());
    expect(renderFn).toHaveBeenCalledWith("first");
    expect(renderFn).not.toHaveBeenCalledWith("second");
  });

  it("re-renders with the new id when the search param changes", () => {
    state.query = "id=po-1";
    const { rerender } = render(ui());
    expect(screen.getByTestId("record")).toHaveTextContent("[po-1]");
    state.query = "id=po-2";
    rerender(ui());
    expect(screen.getByTestId("record")).toHaveTextContent("[po-2]");
    expect(renderFn).toHaveBeenLastCalledWith("po-2");
  });

  it("goes from a record to the empty state when the id is removed, and back", () => {
    state.query = "id=po-1";
    const { rerender } = render(ui());
    state.query = "";
    rerender(ui());
    expect(screen.getByText("No record was chosen.")).toBeInTheDocument();
    expect(screen.queryByTestId("record")).toBeNull();
    state.query = "id=po-3";
    rerender(ui());
    expect(screen.getByTestId("record")).toHaveTextContent("[po-3]");
    expect(screen.queryByText("No record was chosen.")).toBeNull();
  });

  it("reads the id inside Suspense: shows a fallback while the params suspend, then the record", async () => {
    let resolve!: () => void;
    state.pending = new Promise<void>((r) => (resolve = r));
    state.query = "id=po-9";
    const { container } = render(ui());
    expect(renderFn).not.toHaveBeenCalled();
    expect(screen.queryByText("No record was chosen.")).toBeNull();
    expect(container.firstChild).not.toBeNull(); // the skeleton fallback, not an empty tree or a thrown error
    await act(async () => {
      state.pending = null;
      resolve();
    });
    expect(await screen.findByTestId("record")).toHaveTextContent("[po-9]");
  });

  it("does not lower-case or alter the back href", () => {
    render(<RecordRoute backHref="/buying/Purchase-Orders?tab=Open" backLabel="POs" render={renderFn} />);
    expect(screen.getByRole("link", { name: /^Back to pos$/i })).toHaveAttribute("href", "/buying/Purchase-Orders?tab=Open");
  });
});
