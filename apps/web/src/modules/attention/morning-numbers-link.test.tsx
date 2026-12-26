import { render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { OrderList } from "../selling/orders/orders-list";
import { orderRepo } from "../selling/orders/data";
import { MorningNumbers } from "./morning-numbers";

const params = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(params.q) }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 9, 0));
});
afterEach(() => vi.useRealTimers());

it("Orders not shipped equals the rows behind its link, also with an order paid 40 days ago", async () => {
  const count = async () => {
    const { unmount } = render(<MorningNumbers />, { wrapper: AppProviders });
    const link = (await screen.findByText("Orders not shipped")).closest("a")!;
    const seen = { n: Number(link.textContent!.match(/\d+/)![0]), href: link.getAttribute("href")! };
    unmount();
    return seen;
  };
  const before = await count();
  const waiting = (await orderRepo.list({ pageSize: 10_000 })).items.find((o) => o.lines.every((l) => l.shippedQty === 0 && l.cancelledQty === 0))!;
  const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = waiting;
  const paidAt = new Date(2026, 9, 31, 9, 0).toISOString();
  await orderRepo.create({ ...copy, number: "ENZ-999999", payment: { ...copy.payment, paidAt } });

  const { n, href } = await count();
  expect(n).toBe(before.n + 1);
  params.q = href.split("?")[1]!;
  render(<OrderList />, { wrapper: AppProviders });
  expect(await screen.findByText("ENZ-999999")).toBeInTheDocument();
  expect(screen.getByText(new RegExp(`^${n} of \\d+ orders$`))).toBeInTheDocument();
});
