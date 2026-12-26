// E38.1 on the handheld: the real /m layout shows the app-wide message.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_KEY } from "@/src/data/session";
import { storageFullTests, expectSentenceOnce, refuseWrites, settle, toasts } from "@/src/data/storage-full.test-utils";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";
import { HandheldApprovals } from "@/src/modules/handheld/approvals/approvals";
import { CountSheet } from "@/src/modules/handheld/count/count";
import { startCount } from "@/src/modules/stock/counts/data";
import HandheldLayout from "./layout";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/m/count",
  useSearchParams: () => new URLSearchParams(),
}));

storageFullTests();
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const show = (screenUi: ReactElement, userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  render(<HandheldLayout>{screenUi}</HandheldLayout>);
};
const openCount = async () => {
  await startCount("cnt-seed-1", []);
  show(<CountSheet />, "usr-priya");
  fireEvent.click(await screen.findByRole("button", { name: /CNT-000001/ }));
  const input = await screen.findByLabelText("Scan a bin or an item");
  fireEvent.change(input, { target: { value: "sku-pace-tee-charcoal-m" } });
  fireEvent.keyDown(input, { key: "Enter" });
  return screen.findByRole("button", { name: "Save counted" });
};

describe("a full storage on the handheld", () => {
  it("a count shows the sentence once, and keeps its own message next to the form (AC2)", async () => {
    const save = await openCount();
    refuseWrites();
    fireEvent.click(save);
    await expectSentenceOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("The count could not be saved.");
  });

  it("a count that saves shows no pop-up (AC6)", async () => {
    fireEvent.click(await openCount());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    await settle();
    expect(toasts()).toEqual([]);
  });

  it("approving an order shows the sentence once, not in two pop-ups (R1)", async () => {
    show(<HandheldApprovals />, "usr-sujith");
    const approve = await screen.findByRole("button", { name: "Approve" });
    refuseWrites();
    fireEvent.click(approve);
    await expectSentenceOnce();
    expect((await poRepo.get("po-sg-000009"))?.status).toBe("pending-approval");
  });
});
