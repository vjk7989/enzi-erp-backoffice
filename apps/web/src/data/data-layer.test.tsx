import type { Repository } from "@enzi/domain";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { createEntityHooks } from "./entity-hooks";
import { AppProviders, makeQueryClient, useResetDemoData } from "./providers";
import { SESSION_KEY, useSession } from "./session";

type Row = { id: string; createdAt: string; updatedAt: string; name: string };
const rows: Row[] = [];
const repo: Repository<Row> = {
  list: async () => ({ items: [...rows], total: rows.length, page: 1, pageSize: 25 }),
  get: async (id) => rows.find((r) => r.id === id),
  create: async (input) => {
    const r = { ...input, id: String(rows.length + 1), createdAt: "t", updatedAt: "t" };
    rows.push(r);
    return r;
  },
  update: async (id, patch) => Object.assign(rows.find((r) => r.id === id)!, patch),
  remove: async (id) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
};
const hooks = createEntityHooks("rows", repo);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={makeQueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  rows.length = 0;
  localStorage.clear();
});

describe("makeQueryClient", () => {
  it("uses a 30 s staleTime", () => {
    expect(makeQueryClient().getDefaultOptions().queries?.staleTime).toBe(30_000);
  });
});

describe("createEntityHooks", () => {
  it("create, update and remove invalidate the list", async () => {
    const { result } = renderHook(
      () => ({ list: hooks.useList(), create: hooks.useCreate(), update: hooks.useUpdate(), remove: hooks.useRemove() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.data?.total).toBe(0));

    await act(() => result.current.create.mutateAsync({ name: "A" }));
    await waitFor(() => expect(result.current.list.data?.items.map((r) => r.name)).toEqual(["A"]));

    await act(() => result.current.update.mutateAsync({ id: "1", patch: { name: "B" } }));
    await waitFor(() => expect(result.current.list.data?.items[0].name).toBe("B"));

    await act(() => result.current.remove.mutateAsync("1"));
    await waitFor(() => expect(result.current.list.data?.total).toBe(0));
  });

  it("useOne is disabled without an id", () => {
    const { result } = renderHook(() => hooks.useOne(undefined), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
  });
});

describe("session", () => {
  const providers = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

  it("defaults to the founder and switches user with permissions", () => {
    const { result } = renderHook(() => useSession(), { wrapper: providers });
    expect(result.current.user.role).toBe("founder");
    expect(result.current.can("po.changePrice")).toBe(true);
    act(() => result.current.setUser("usr-aditi"));
    expect(result.current.user.name).toBe("Aditi Rao");
    expect(result.current.can("po.raise")).toBe(true);
    expect(result.current.can("po.changePrice")).toBe(false);
    expect(localStorage.getItem(SESSION_KEY)).toBe("usr-aditi");
  });

  it("restores the persisted user", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    const { result } = renderHook(() => useSession(), { wrapper: providers });
    await waitFor(() => expect(result.current.user.name).toBe("Farah Khan"));
  });

  it("ignores an unknown user id", () => {
    const { result } = renderHook(() => useSession(), { wrapper: providers });
    act(() => result.current.setUser("nope"));
    expect(result.current.user.role).toBe("founder");
  });

  it("useResetDemoData resets the user without a reload", async () => {
    const { result } = renderHook(() => ({ s: useSession(), reset: useResetDemoData() }), { wrapper: providers });
    act(() => result.current.s.setUser("usr-aditi"));
    expect(result.current.s.user.role).toBe("sourcing");
    act(() => result.current.reset());
    await waitFor(() => expect(result.current.s.user.role).toBe("founder"));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe("session: strict mode and stale sign-ins", () => {
  const Probe = () => {
    const s = useSession();
    return <p>{`user:${s.user?.name ?? "nobody"} signedIn:${s.signedIn} can:${s.can("po.raise")}`}</p>;
  };

  it("a strict session has nobody and can() says no when nobody is signed in", async () => {
    localStorage.clear();
    render(<Probe />, { wrapper: ({ children }) => <AppProviders strictSession>{children}</AppProviders> });
    expect(await screen.findByText("user:nobody signedIn:false can:false")).toBeInTheDocument();
  });

  it("a saved sign-in for a switched-off or missing account is cleared", async () => {
    localStorage.clear();
    localStorage.setItem(SESSION_KEY, "usr-ghost");
    render(<Probe />, { wrapper: AppProviders });
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
  });
});
