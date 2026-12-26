import { Toaster, toast } from "@enzi/ui";
import { act, render, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { AppProviders } from "./providers";
import { SESSION_KEY } from "./session";

/** The sentence of E38.1, typed here and not imported: a changed text must fail the tests. */
export const SENTENCE = "This browser's storage is full. Export what you need, then reset the demo data.";
export const GENERAL = "Could not save. Try again.";

export const quota = (name = "QuotaExceededError") => new DOMException("full", name);

// As in every browser (Web IDL). jsdom takes Error from its own realm, so there `instanceof Error` is false and a
// screen's "e instanceof Error ? e.message : …" would show a text that no user sees.
if (!(quota() instanceof Error)) Object.setPrototypeOf(DOMException.prototype, Error.prototype);

/** From now on storage refuses the writes to these keys (all of them by default). Reading still works. */
export function refuseWrites(refused: (key: string) => boolean = () => true, error: unknown = quota()) {
  const real = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
    if (refused(key)) throw error;
    real.call(this, key, value);
  });
}

/** A real screen for this user, with the real message area of the console layout. */
export function renderConsole(ui: ReactElement, userId = "usr-sujith") {
  localStorage.setItem(SESSION_KEY, userId);
  return render(
    <AppProviders>
      {ui}
      <Toaster />
    </AppProviders>,
  );
}

export const toasts = () => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.textContent ?? "");
/** Long enough for a second message, or a wrong one, to appear. */
export const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 150)));

/** The sentence is the one and only pop-up message, also after a moment. */
export async function expectSentenceOnce() {
  await waitFor(() => expect(toasts()).toContain(SENTENCE), { timeout: 5000 });
  await settle();
  expect(toasts()).toEqual([SENTENCE]);
}

/**
 * Sets up a test file that fills the storage: no message is left over from the test before, and refusals may escape.
 * Handlers with `try … finally` let the refusal go on (AC1: the screens are not edited), so it ends as an unhandled
 * rejection or a window error. Those of a full storage are expected here; any other one fails the test.
 */
export function storageFullTests() {
  let before: NodeJS.UnhandledRejectionListener[] = [];
  const loose: unknown[] = [];
  const onRejection = (e: unknown) => void loose.push(e);
  const onError = (e: ErrorEvent) => {
    e.preventDefault();
    loose.push(e.error);
  };
  beforeEach(() => {
    loose.length = 0;
    before = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    process.on("unhandledRejection", onRejection);
    window.addEventListener("error", onError);
  });
  afterEach(async () => {
    // The message list outlives a test: a new Toaster shows what was not dismissed. The dismissal takes a frame.
    toast.dismiss();
    await new Promise((r) => setTimeout(r, 100));
    window.removeEventListener("error", onError);
    process.removeAllListeners("unhandledRejection");
    for (const l of before) process.on("unhandledRejection", l);
    expect(loose.filter((e) => (e as { name?: string } | null)?.name !== "QuotaExceededError")).toEqual([]);
  });
}
