// E38.1 edges: the app-wide message itself, FormScreen, users, today's list and the audit line.
import { toast } from "@enzi/ui";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTodayState } from "@/src/modules/attention/today-state";
import { locationRepo } from "@/src/modules/buying/masters";
import { UsersPage } from "@/src/modules/settings/users-page";
import { FormScreen } from "../shell/form-screen";
import { AUDIT_KEY } from "./local-store";
import { AppProviders } from "./providers";
import { GENERAL, SENTENCE, storageFullTests, expectSentenceOnce, quota, refuseWrites, renderConsole, settle, toasts } from "./storage-full.test-utils";
import { readUsers, saveUsers } from "./users";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

storageFullTests();
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const form = (onSubmit: () => void | Promise<void>) => (
  <FormScreen eyebrow="e" title="t" submitLabel="Save" cancelHref="/" onSubmit={onSubmit}>
    x
  </FormScreen>
);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const PLACE = "loc-store-bandra";
const rename = async (name: string) => void (await locationRepo.update(PLACE, { name }));

describe("the app-wide message", () => {
  it("AC3, AC4: several refused writes of one save, in different stores, give one message and no general one", async () => {
    const refusals: string[] = [];
    renderConsole(
      form(async () => {
        const all = await Promise.allSettled([rename("A"), rename("B"), (async () => saveUsers(readUsers()))()]);
        for (const r of all) if (r.status === "rejected") refusals.push((r.reason as Error).message);
        throw (all[0] as PromiseRejectedResult).reason;
      }),
    );
    refuseWrites();
    save();
    await expectSentenceOnce();
    expect(refusals).toEqual([SENTENCE, SENTENCE, SENTENCE]);
  });

  it("R1: a failure after the first message has gone shows it again", async () => {
    renderConsole(form(() => rename("A")));
    refuseWrites();
    save();
    await expectSentenceOnce();
    await waitFor(() => expect(toasts()).toEqual([]), { timeout: 8000 });
    save();
    await expectSentenceOnce();
  });

  it("the older Firefox name for a full storage gives the same single message", async () => {
    renderConsole(form(() => rename("A")));
    refuseWrites(undefined, quota("NS_ERROR_DOM_QUOTA_REACHED"));
    save();
    await expectSentenceOnce();
  });

  it.each([
    ["a fault in the code", () => Promise.reject(new Error("boom"))],
    ["an Error that only has the storage error's name in its text", () => Promise.reject(new Error("QuotaExceededError"))],
    ["another DOMException", () => Promise.reject(quota("SecurityError"))],
  ])("%s still says 'Could not save. Try again.' and nothing about storage", async (_, onSubmit) => {
    renderConsole(form(onSubmit));
    save();
    await waitFor(() => expect(toasts()).toEqual([GENERAL]));
    await settle();
    expect(toasts()).toEqual([GENERAL]);
  });

  it("storage that refuses for another reason than space gives the general message only", async () => {
    renderConsole(form(() => rename("A")));
    refuseWrites(undefined, quota("SecurityError"));
    save();
    await waitFor(() => expect(toasts()).toEqual([GENERAL]));
    await settle();
    expect(toasts()).toEqual([GENERAL]);
  });

  it("AC6: a normal save shows nothing", async () => {
    renderConsole(form(() => rename("New name")));
    save();
    await waitFor(async () => expect((await locationRepo.get(PLACE))?.name).toBe("New name"));
    await settle();
    expect(toasts()).toEqual([]);
  });

  it("the audit line failing alone shows nothing and the save goes through", async () => {
    renderConsole(form(() => rename("New name")));
    const spy = refuseWrites((key) => key === AUDIT_KEY);
    save();
    await waitFor(async () => expect((await locationRepo.get(PLACE))?.name).toBe("New name"));
    await settle();
    expect(spy.mock.calls.map(([key]) => key)).toContain(AUDIT_KEY); // the line was tried, and refused
    expect(toasts()).toEqual([]);
  });

  it("StrictMode listens once, and unmounting stops it", () => {
    const error = vi.spyOn(toast, "error").mockImplementation(() => "id");
    const { unmount } = render(
      <StrictMode>
        <AppProviders>x</AppProviders>
      </StrictMode>,
    );
    refuseWrites();
    expect(() => saveUsers([])).toThrow(SENTENCE);
    expect(error).toHaveBeenCalledTimes(1);
    unmount();
    expect(() => saveUsers([])).toThrow(SENTENCE);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe("the two stores that wrote to storage directly", () => {
  it("AC5: adding a person with a full storage shows the sentence, keeps the dialog and does not say they can sign in", async () => {
    renderConsole(<UsersPage />);
    const before = readUsers();
    fireEvent.click(await screen.findByRole("button", { name: "Add a person" }));
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Test Person" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test.person@enzi.example" } });
    fireEvent.change(screen.getByLabelText("Demo password"), { target: { value: "pw" } });
    refuseWrites();
    fireEvent.click(screen.getByRole("button", { name: "Add this person" }));
    await expectSentenceOnce();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(readUsers()).toEqual(before);
  });

  it("marking a task of today as done with a full storage shows it, and the task stays open", async () => {
    renderConsole(<p>today</p>);
    const { result } = renderHook(() => useTodayState("usr-sujith"));
    refuseWrites();
    expect(() => result.current.markDone("task-1", "Task")).toThrow(SENTENCE);
    await expectSentenceOnce();
    expect(result.current.done).toEqual([]);
  });
});
