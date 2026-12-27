import { render, screen } from "@testing-library/react";
import { usePathname } from "next/navigation";

import SettingsPage from "@/app/(console)/settings/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { NeedsAttention } from "@/src/modules/attention/needs-attention";
import { TodayScreen } from "@/src/modules/attention/today";

import { AreaGuard } from "./area-guard";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(SESSION_KEY, "usr-devika");
});

it.each([
  ["Today", TodayScreen],
  ["Needs attention", NeedsAttention],
  ["Settings", SettingsPage],
])("HR opens %s", async (_name, Page) => {
  render(<Page />, { wrapper: AppProviders });
  expect((await screen.findAllByRole("heading", { level: 1 })).length).toBeGreaterThan(0);
});

it("HR cannot open Money", () => {
  vi.mocked(usePathname).mockReturnValue("/money");
  render(
    <AreaGuard>
      <p>the page</p>
    </AreaGuard>,
    { wrapper: AppProviders },
  );
  expect(screen.queryByText("the page")).not.toBeInTheDocument();
});
