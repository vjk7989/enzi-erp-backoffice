import { Toaster, toast } from "@enzi/ui";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormScreen } from "../shell/form-screen";
import { AppProviders } from "./providers";
import { saveUsers } from "./users";

const SENTENCE = "This browser's storage is full. Export what you need, then reset the demo data.";

const fill = () =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });

afterEach(() => vi.restoreAllMocks());

describe("a full storage", () => {
  it("shows one message for several refused writes", async () => {
    render(<Toaster />, { wrapper: AppProviders });
    fill();
    expect(() => saveUsers([])).toThrow(SENTENCE);
    expect(() => saveUsers([])).toThrow(SENTENCE);
    await waitFor(() => expect(screen.getAllByText(SENTENCE)).toHaveLength(1));
  });

  it("FormScreen adds no second message", async () => {
    const spy = vi.spyOn(toast, "error").mockImplementation(() => "id");
    const onSubmit = vi.fn(async () => saveUsers([]));
    render(
      <FormScreen eyebrow="e" title="t" submitLabel="Save" cancelHref="/" onSubmit={onSubmit}>
        x
      </FormScreen>,
      { wrapper: AppProviders },
    );
    fill();
    screen.getByRole("button", { name: "Save" }).click();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    await onSubmit.mock.results[0].value.catch(() => {});
    expect(spy.mock.calls).toEqual([[SENTENCE, { id: "storage-full" }]]);
  });
});
