import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { AppProviders } from "./providers";
import { resetAll } from "./local-store";
import { logActivity, useActivity, useLogActivity } from "./activity";

const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

beforeEach(() => resetAll());

describe("activity log", () => {
  it("lists a record's entries newest first and ignores other records", async () => {
    await logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "Older", at: "2026-03-01T10:00:00Z" });
    await logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "Newer", at: "2026-03-02T10:00:00Z" });
    await logActivity({ recordType: "supplier", recordId: "b", by: "Aditi", text: "Other record", at: "2026-03-03T10:00:00Z" });
    await logActivity({ recordType: "contract", recordId: "a", by: "Aditi", text: "Other type", at: "2026-03-04T10:00:00Z" });
    const { result } = renderHook(() => useActivity("supplier", "a"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(result.current.data?.map((a) => a.text)).toEqual(["Newer", "Older"]);
  });

  it("stamps the time when none is given and refreshes mounted lists", async () => {
    const { result } = renderHook(() => ({ list: useActivity("supplier", "z"), log: useLogActivity() }), { wrapper });
    await waitFor(() => expect(result.current.list.data).toEqual([]));
    await act(() => result.current.log({ recordType: "supplier", recordId: "z", by: "Aditi", text: "Did a thing" }));
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    expect(Number.isNaN(Date.parse(result.current.list.data![0].at))).toBe(false);
  });

  it("refuses an empty sentence", async () => {
    await expect(logActivity({ recordType: "supplier", recordId: "a", by: "Aditi", text: "" })).rejects.toThrow();
  });
});
