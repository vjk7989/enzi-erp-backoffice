import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { renderAs } from "../../buying/purchase-orders/test-utils";
import { OrderList } from "../orders/orders-list";
import { SessionsList } from "../till/sessions-list";

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.q), useRouter: () => ({ push: vi.fn() }), usePathname: () => "/selling" }));
beforeEach(() => resetAll());

describe("overview tile targets open on the chip they name", () => {
  it("orders: ?chip=not-shipped selects Not yet shipped; an unknown chip falls back to Open", async () => {
    params.q = "chip=not-shipped";
    const { unmount } = renderAs(<OrderList />);
    expect(await screen.findByRole("radio", { name: "Not yet shipped" })).toBeChecked();
    unmount();
    params.q = "chip=bogus";
    renderAs(<OrderList />);
    expect(await screen.findByRole("radio", { name: "Open" })).toBeChecked();
  });

  it("till sessions: ?chip=difference selects Difference", async () => {
    params.q = "chip=difference";
    renderAs(<SessionsList />);
    expect(await screen.findByRole("radio", { name: "Difference" })).toBeChecked();
  });
});

describe("open till differences tile", () => {
  it("counts the same sessions the user's list shows on the Difference chip", async () => {
    const { SellingOverview } = await import("./selling-overview");
    for (const [id, count] of [["usr-priya", 0], ["usr-sujith", 1], ["usr-farah", 1]] as const) {
      params.q = "";
      const o = renderAs(<SellingOverview />, id);
      expect((await screen.findByText("Open till differences")).closest("a")!.textContent, id).toContain(`Open till differences${count}`);
      o.unmount();
      params.q = "chip=difference";
      const l = renderAs(<SessionsList />, id);
      await screen.findByRole("radio", { name: "Difference" });
      expect(await screen.findByText(new RegExp(`^${count} of \\d+ till sessions`)), id).toBeInTheDocument();
      l.unmount();
    }
  });
});
