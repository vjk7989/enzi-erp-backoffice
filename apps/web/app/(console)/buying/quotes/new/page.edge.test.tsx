import { act, render, screen } from "@testing-library/react";
import { isValidElement, Suspense } from "react";

import { QuoteFormRoute } from "@/src/modules/buying/quotes/form-route";

import Page from "./page";

// Stand-in for the real form: shows the prop it got, so the route's reading of the URL is what is tested.
vi.mock("@/src/modules/buying/quotes/form", () => ({
  QuoteForm: ({ fromRequisition }: { fromRequisition?: string }) => (
    <p data-testid="form">{fromRequisition === undefined ? "blank" : `from:[${fromRequisition}]`}</p>
  ),
}));

const state = vi.hoisted(() => ({ query: "", pending: null as Promise<void> | null }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (state.pending) throw state.pending;
    return new URLSearchParams(state.query);
  },
}));

beforeEach(() => {
  state.query = "";
  state.pending = null;
});

describe("new quote page (static export, ADR-029)", () => {
  it("is a plain (non-async) page whose body sits inside Suspense", () => {
    const el = Page();
    expect(el).not.toBeInstanceOf(Promise);
    expect(isValidElement(el)).toBe(true);
    expect((el as React.ReactElement).type).toBe(Suspense);
    expect(Page.length).toBe(0); // takes no searchParams prop
  });

  it("shows nothing while the params suspend, then the form from the requisition", async () => {
    let resolve!: () => void;
    state.pending = new Promise<void>((r) => (resolve = r));
    state.query = "fromRequisition=req-001";
    render(<Page />);
    expect(screen.queryByTestId("form")).toBeNull();
    await act(async () => {
      state.pending = null;
      resolve();
    });
    expect(await screen.findByTestId("form")).toHaveTextContent("from:[req-001]");
  });

  it.each([
    ["no query", ""],
    ["only an unrelated param", "id=req-001"],
    ["a differently cased key", "FromRequisition=req-001"],
  ])("gives a blank form for %s", (_what, q) => {
    state.query = q;
    render(<Page />);
    expect(screen.getByTestId("form")).toHaveTextContent("blank");
  });

  it("passes an empty fromRequisition through as an empty string (the form treats it as none)", () => {
    state.query = "fromRequisition=";
    render(<QuoteFormRoute />);
    expect(screen.getByTestId("form")).toHaveTextContent("from:[]");
  });

  it.each([
    ["an encoded id", `fromRequisition=${encodeURIComponent("REQ 1/2&x")}`, "REQ 1/2&x"],
    ["a percent-looking id, decoded once", "fromRequisition=%2541", "%41"],
    ["the first of a repeated param", "fromRequisition=a&fromRequisition=b", "a"],
  ])("passes %s exactly", (_what, q, expected) => {
    state.query = q;
    render(<QuoteFormRoute />);
    expect(screen.getByTestId("form")).toHaveTextContent(`from:[${expected}]`);
  });
});
