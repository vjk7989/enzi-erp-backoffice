import { act, render, screen, waitFor, within } from "@testing-library/react";
import { Component, type ReactNode } from "react";

/** Edge cases for E37.3: the Today badge loads by itself, so the menu must not depend on it. */

vi.mock("next/navigation", () => ({ usePathname: () => "/stock", useRouter: () => ({ push: vi.fn() }) }));
// Next swaps next/dynamic for this one in app/ routes; plain Vitest would get the pages-router one, which hides errors.
vi.mock("next/dynamic", async () => {
  const real = (await import("next/dist/shared/lib/app-dynamic")) as unknown as { default: unknown };
  const inner = real.default as { default?: unknown };
  return { default: inner.default ?? inner };
});

/** Stands for the app around the menu: an error that gets this far has taken the menu down. */
class Outside extends Component<{ children: ReactNode }, { down: boolean }> {
  state = { down: false };
  static getDerivedStateFromError = () => ({ down: true });
  render = () => (this.state.down ? <p>the menu is gone</p> : this.props.children);
}

type Badge = typeof import("./today-count");
/** The menu with fresh modules, so its badge is loaded anew. `load` replaces the way the badge code arrives. */
const show = async (userId: string, { load, page = false }: { load?: (real: () => Promise<Badge>) => Promise<Badge>; page?: boolean } = {}) => {
  localStorage.setItem("enzi:v1:session", userId);
  vi.resetModules();
  if (load) vi.doMock("./today-count", () => load(() => vi.importActual<Badge>("./today-count")));
  else vi.doUnmock("./today-count");
  const { AppProviders } = await import("@/src/data/providers");
  const { useSession } = await import("@/src/data/session");
  const { TodayScreen } = await import("@/src/modules/attention/today");
  const { Sidebar } = await import("./sidebar");
  let session!: ReturnType<typeof useSession>;
  const Probe = () => {
    session = useSession();
    return null;
  };
  render(
    <Outside>
      <Probe />
      <Sidebar />
      {page && <TodayScreen />}
    </Outside>,
    { wrapper: AppProviders },
  );
  return { setUser: (id: string) => act(() => session.setUser(id)) };
};

const menu = () => screen.getByRole("navigation", { name: "Main" });
const links = () => within(menu()).getAllByRole("link");
const hrefs = () => links().map((a) => a.getAttribute("href"));
const badge = () => within(within(menu()).getByRole("link", { name: /^Today/ })).queryByText(/^\d+$/);
const FOUNDER_MENU = ["/today", "/needs-attention", "/buying", "/warehouse", "/making", "/selling", "/money", "/reports", "/settings"];
const LOAD = { timeout: 10_000 };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("the menu and all its links show while the badge is still loading, and the badge then changes nothing else", async () => {
  let arrive!: () => void;
  const gate = new Promise<void>((r) => (arrive = r));
  await show("usr-sujith", { load: async (real) => (await gate, real()) });
  expect(hrefs()).toEqual(expect.arrayContaining([...FOUNDER_MENU, "/stock", "/stock/styles"]));
  for (const link of links()) expect(link).toBeVisible();
  expect(badge()).toBeNull();
  const before = menu().innerHTML;
  await act(async () => arrive());
  await waitFor(() => expect(badge()).not.toBeNull(), LOAD);
  const after = menu().cloneNode(true) as HTMLElement;
  const added = [...after.querySelectorAll('a[href="/today"] > span')].filter((s) => /^\d+$/.test(s.textContent ?? ""));
  expect(added).toHaveLength(1);
  expect(added[0]).toBe(added[0].parentElement!.lastElementChild);
  added[0].remove();
  expect(after.innerHTML).toBe(before);
});

it("shows the number of the Today page, on that row only, and follows a change of user down to none", async () => {
  // Meera (QC) owns the seeded re-inspection; with no inspections she has nothing.
  localStorage.setItem("enzi:v1:inspections", "[]");
  const { setUser } = await show("usr-aditi", { page: true });
  const toGo = () => Number(/^(\d+) things? needs? you today/.exec(screen.getByText(/^(\d+ things? needs? you today|Nothing needs you right now)\. Everything/).textContent ?? "")?.[1] ?? 0);
  await screen.findByRole("heading", { level: 1, name: /Aditi/ }, LOAD);
  await waitFor(() => expect(badge()).not.toBeNull(), LOAD);
  const aditi = toGo();
  expect(aditi).toBeGreaterThan(0);
  expect(badge()).toHaveTextContent(String(aditi));
  expect(links().filter((a) => /\d/.test(a.textContent ?? "")).map((a) => a.getAttribute("href"))).toEqual(["/today"]);

  setUser("usr-sujith");
  await screen.findByRole("heading", { level: 1, name: /Sujith/ }, LOAD);
  expect(toGo()).not.toBe(aditi);
  expect(badge()).toHaveTextContent(String(toGo()));

  setUser("usr-meera");
  await screen.findByRole("heading", { level: 1, name: /Meera/ }, LOAD);
  expect(toGo()).toBe(0);
  expect(badge()).toBeNull();
});

describe("when the badge fails, the menu stays", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 300)));

  it("its code cannot be downloaded", async () => {
    const asked = vi.fn();
    await show("usr-sujith", { load: () => (asked(), Promise.reject(new Error("ChunkLoadError"))) });
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await settle();
    expect(screen.queryByText("the menu is gone")).toBeNull();
    expect(hrefs()).toEqual(expect.arrayContaining(FOUNDER_MENU));
  });

  it("the count itself throws", async () => {
    const counted = vi.fn();
    const TodayCount = () => {
      counted();
      throw new Error("bad record");
    };
    await show("usr-sujith", { load: async () => ({ TodayCount }) });
    await waitFor(() => expect(counted).toHaveBeenCalled());
    await settle();
    expect(screen.queryByText("the menu is gone")).toBeNull();
    expect(hrefs()).toEqual(expect.arrayContaining(FOUNDER_MENU));
  });
});
