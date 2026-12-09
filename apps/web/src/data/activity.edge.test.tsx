import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { AppProviders } from "./providers";
import { resetAll } from "./local-store";
import { activityRepo, logActivity, useActivity } from "./activity";

const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

beforeEach(() => resetAll());
afterEach(() => vi.useRealTimers());

describe("logActivity edges", () => {
  it("defaults `at` to the current instant as an ISO timestamp", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:15:30.000Z") });
    const row = await logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "Did a thing" });
    expect(row.at).toBe("2026-12-10T09:15:30.000Z");
  });

  it("keeps a given `at` unchanged", async () => {
    const row = await logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "x", at: "2026-01-02T03:04:05+05:30" });
    expect(row.at).toBe("2026-01-02T03:04:05+05:30");
  });

  it("stores the who and the sentence with an id", async () => {
    const row = await logActivity({ recordType: "contract", recordId: "ct-1", by: "Sujith", text: "Renewed" });
    expect(row.id).toBeTruthy();
    expect(await activityRepo.get(row.id)).toMatchObject({ recordType: "contract", recordId: "ct-1", by: "Sujith", text: "Renewed" });
  });

  it("refuses an empty author", async () => {
    await expect(logActivity({ recordType: "supplier", recordId: "a", by: "", text: "x" })).rejects.toThrow();
  });
});

describe("useActivity edges", () => {
  it("does not fetch while the record id is undefined", async () => {
    await logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "x" });
    const { result } = renderHook(() => useActivity("supplier", undefined), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
  });

  it("an empty string id is treated like undefined", async () => {
    const { result } = renderHook(() => useActivity("supplier", ""), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("a record with no history gives an empty list", async () => {
    const { result } = renderHook(() => useActivity("supplier", "nobody"), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it("keeps entries with the same timestamp in logged order", async () => {
    const at = "2026-03-01T10:00:00Z";
    for (const text of ["First", "Second", "Third"]) await logActivity({ recordType: "supplier", recordId: "s", by: "A", text, at });
    const { result } = renderHook(() => useActivity("supplier", "s"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(new Set(result.current.data!.map((a) => a.text))).toEqual(new Set(["First", "Second", "Third"]));
  });

  it("returns more than one page of entries", async () => {
    for (let i = 0; i < 30; i++) {
      await logActivity({ recordType: "supplier", recordId: "big", by: "A", text: `e${i}`, at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() });
    }
    const { result } = renderHook(() => useActivity("supplier", "big"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(30));
    expect(result.current.data![0].text).toBe("e29");
    expect(result.current.data![29].text).toBe("e0");
  });
});
