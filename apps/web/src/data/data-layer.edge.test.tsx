import type { Repository } from "@enzi/domain";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { z } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEntityHooks } from "./entity-hooks";
import { createLocalRepository } from "./local-store";
import { AppProviders, makeQueryClient, useResetDemoData } from "./providers";
import { SESSION_KEY, useSession } from "./session";
import seedUsers from "./seed/users.json";

type Row = { id: string; createdAt: string; updatedAt: string; name: string };

function spyRepo() {
  const rows: Row[] = [];
  let n = 0;
  const repo: Repository<Row> = {
    list: vi.fn(async () => ({ items: [...rows], total: rows.length, page: 1, pageSize: 25 })),
    get: vi.fn(async (id: string) => rows.find((r) => r.id === id)),
    create: vi.fn(async (input) => {
      const r = { ...input, id: String(++n), createdAt: "t", updatedAt: "t" };
      rows.push(r);
      return r;
    }),
    update: vi.fn(async (id: string, patch) => {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new Error("not found");
      return Object.assign(r, patch);
    }),
    remove: vi.fn(async (id: string) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
    }),
  };
  return { repo, rows };
}

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

beforeEach(() => localStorage.clear());

describe("createEntityHooks: shape", () => {
  it("returns exactly the five hooks", () => {
    const { repo } = spyRepo();
    expect(Object.keys(createEntityHooks("k", repo)).sort()).toEqual(
      ["useCreate", "useList", "useOne", "useRemove", "useUpdate"],
    );
  });
});

describe("useOne", () => {
  it("undefined id never calls repo.get", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const { result } = renderHook(() => hooks.useOne(undefined), { wrapper: wrap(makeQueryClient()) });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
    expect(repo.get).not.toHaveBeenCalled();
  });
  it("empty-string id is also treated as no id", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    renderHook(() => hooks.useOne(""), { wrapper: wrap(makeQueryClient()) });
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.get).not.toHaveBeenCalled();
  });
  it("fetches once the id becomes defined", async () => {
    const { repo, rows } = spyRepo();
    rows.push({ id: "a", name: "A", createdAt: "t", updatedAt: "t" });
    const hooks = createEntityHooks("k", repo);
    const { result, rerender } = renderHook(({ id }: { id?: string }) => hooks.useOne(id), {
      wrapper: wrap(makeQueryClient()),
      initialProps: {},
    });
    expect(repo.get).not.toHaveBeenCalled();
    rerender({ id: "a" });
    await waitFor(() => expect(result.current.data?.name).toBe("A"));
    expect(repo.get).toHaveBeenCalledWith("a");
  });
  it("unknown id settles without error", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const { result } = renderHook(() => hooks.useOne("missing"), { wrapper: wrap(makeQueryClient()) });
    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(result.current.error?.message ?? null).toBeNull();
    expect(result.current.isError).toBe(false);
  });
});

describe("mutations invalidate and refetch lists", () => {
  it("each mutation refetches every list variant (different queries) for the key", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const { result } = renderHook(
      () => ({
        a: hooks.useList(),
        b: hooks.useList({ search: "x" }),
        create: hooks.useCreate(),
        update: hooks.useUpdate(),
        remove: hooks.useRemove(),
      }),
      { wrapper: wrap(makeQueryClient()) },
    );
    await waitFor(() => expect(result.current.a.isSuccess && result.current.b.isSuccess).toBe(true));
    expect(repo.list).toHaveBeenCalledTimes(2);

    await act(() => result.current.create.mutateAsync({ name: "A" }));
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(4));

    await act(() => result.current.update.mutateAsync({ id: "1", patch: { name: "B" } }));
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(6));
    expect(repo.update).toHaveBeenCalledWith("1", { name: "B" });

    await act(() => result.current.remove.mutateAsync("1"));
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(8));
    expect(repo.remove).toHaveBeenCalledWith("1");
  });

  it("does not invalidate another entity key", async () => {
    const one = spyRepo();
    const two = spyRepo();
    const h1 = createEntityHooks("one", one.repo);
    const h2 = createEntityHooks("two", two.repo);
    const { result } = renderHook(() => ({ l1: h1.useList(), l2: h2.useList(), c1: h1.useCreate() }), {
      wrapper: wrap(makeQueryClient()),
    });
    await waitFor(() => expect(result.current.l2.isSuccess).toBe(true));
    await act(() => result.current.c1.mutateAsync({ name: "A" }));
    await waitFor(() => expect(one.repo.list).toHaveBeenCalledTimes(2));
    expect(two.repo.list).toHaveBeenCalledTimes(1);
  });

  it("a failed update does not refetch and surfaces the error", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const { result } = renderHook(() => ({ list: hooks.useList(), update: hooks.useUpdate() }), {
      wrapper: wrap(makeQueryClient()),
    });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    await act(async () => {
      await result.current.update.mutateAsync({ id: "nope", patch: { name: "x" } }).catch(() => undefined);
    });
    await waitFor(() => expect(result.current.update.isError).toBe(true));
    expect(repo.list).toHaveBeenCalledTimes(1);
  });

  it("works end-to-end with the local repository", async () => {
    const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });
    const repo = createLocalRepository<Row>({ name: "e2e", schema: Schema, seed: [{ id: "s1", name: "Seed" }], version: 1 });
    const hooks = createEntityHooks("e2e", repo);
    const { result } = renderHook(() => ({ list: hooks.useList(), create: hooks.useCreate() }), {
      wrapper: wrap(makeQueryClient()),
    });
    await waitFor(() => expect(result.current.list.data?.total).toBe(1));
    await act(() => result.current.create.mutateAsync({ name: "New" }));
    await waitFor(() => expect(result.current.list.data?.total).toBe(2));
  });
});

describe("staleTime 30 s", () => {
  it("a second subscriber within staleTime does not refetch", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const client = makeQueryClient();
    const first = renderHook(() => hooks.useList(), { wrapper: wrap(client) });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();
    const second = renderHook(() => hooks.useList(), { wrapper: wrap(client) });
    expect(second.result.current.isSuccess).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(repo.list).toHaveBeenCalledTimes(1);
  });
  it("data becomes stale only after 30 s (both sides of the limit)", async () => {
    const { repo } = spyRepo();
    const hooks = createEntityHooks("k", repo);
    const client = makeQueryClient();
    const { result } = renderHook(() => hooks.useList(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const q = client.getQueryCache().find({ queryKey: ["k", "list", {}] })!;
    const at = q.state.dataUpdatedAt;
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(at + 29_999);
    expect(q.isStaleByTime(30_000)).toBe(false);
    now.mockReturnValue(at + 30_001);
    expect(q.isStaleByTime(30_000)).toBe(true);
    now.mockRestore();
    expect(client.getDefaultOptions().queries?.staleTime).toBe(30_000);
  });
  it("each call creates an independent client", () => {
    expect(makeQueryClient()).not.toBe(makeQueryClient());
  });
});

describe("useSession", () => {
  const appWrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;

  it("throws outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useSession())).toThrow();
    vi.mocked(console.error).mockRestore();
  });

  it("exposes user, users, setUser and can; defaults to the first seed user", () => {
    const { result } = renderHook(() => useSession(), { wrapper: appWrapper });
    expect(result.current.user.id).toBe(seedUsers[0].id);
    expect(result.current.users.map((u) => u.id)).toEqual(seedUsers.map((u) => u.id));
    expect(typeof result.current.setUser).toBe("function");
    expect(result.current.can("po.changePrice")).toBe(result.current.user.role === "founder");
  });

  it("setUser switches the user and can() follows the new role", () => {
    const designer = seedUsers.find((u) => u.role === "designer")!;
    const { result } = renderHook(() => useSession(), { wrapper: appWrapper });
    act(() => result.current.setUser(designer.id));
    expect(result.current.user.id).toBe(designer.id);
    expect(result.current.can("sample.approve")).toBe(true);
    expect(result.current.can("po.raise")).toBe(false);
  });

  it("the chosen user persists across a remount", () => {
    const qc = seedUsers.find((u) => u.role === "qc")!;
    const first = renderHook(() => useSession(), { wrapper: appWrapper });
    act(() => first.result.current.setUser(qc.id));
    first.unmount();
    expect(localStorage.getItem(SESSION_KEY)).toBe(qc.id);
    const second = renderHook(() => useSession(), { wrapper: appWrapper });
    expect(second.result.current.user.id).toBe(qc.id);
  });

  it("an unknown saved id falls back to the default user", () => {
    localStorage.setItem(SESSION_KEY, "usr-ghost");
    const { result } = renderHook(() => useSession(), { wrapper: appWrapper });
    expect(result.current.user.id).toBe(seedUsers[0].id);
  });

  it("an empty saved id falls back to the default user", () => {
    localStorage.setItem(SESSION_KEY, "");
    const { result } = renderHook(() => useSession(), { wrapper: appWrapper });
    expect(result.current.user.id).toBe(seedUsers[0].id);
  });

  it("setUser with an unknown id is ignored and not persisted", () => {
    const { result } = renderHook(() => useSession(), { wrapper: appWrapper });
    act(() => result.current.setUser("usr-ghost"));
    expect(result.current.user.id).toBe(seedUsers[0].id);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("two mounted consumers stay in sync", () => {
    const finance = seedUsers.find((u) => u.role === "finance")!;
    function Show({ label }: { label: string }) {
      return <span data-testid={label}>{useSession().user.id}</span>;
    }
    let setter: (id: string) => void = () => undefined;
    function Grab() {
      setter = useSession().setUser;
      return null;
    }
    render(
      <AppProviders>
        <Show label="a" />
        <Grab />
      </AppProviders>,
    );
    render(
      <AppProviders>
        <Show label="b" />
      </AppProviders>,
    );
    act(() => setter(finance.id));
    expect(screen.getByTestId("a").textContent).toBe(finance.id);
    expect(screen.getByTestId("b").textContent).toBe(finance.id);
  });
});

describe("useResetDemoData", () => {
  const Schema = z.object({ id: z.string(), createdAt: z.string(), updatedAt: z.string(), name: z.string().min(1) });

  it("restores seed data and the default user without a reload", async () => {
    const repo = createLocalRepository<Row>({ name: "reset", schema: Schema, seed: [{ id: "s1", name: "Seed" }], version: 1 });
    const hooks = createEntityHooks("reset", repo);
    const sourcing = seedUsers.find((u) => u.role === "sourcing")!;
    const { result } = renderHook(
      () => ({
        list: hooks.useList(),
        create: hooks.useCreate(),
        remove: hooks.useRemove(),
        session: useSession(),
        reset: useResetDemoData(),
      }),
      { wrapper: ({ children }) => <AppProviders>{children}</AppProviders> },
    );
    await waitFor(() => expect(result.current.list.data?.total).toBe(1));
    await act(() => result.current.create.mutateAsync({ name: "Extra" }));
    await act(() => result.current.remove.mutateAsync("s1"));
    act(() => result.current.session.setUser(sourcing.id));
    await waitFor(() => expect(result.current.list.data?.items.map((r) => r.name)).toEqual(["Extra"]));
    expect(result.current.session.user.id).toBe(sourcing.id);

    act(() => result.current.reset());

    await waitFor(() => expect(result.current.list.data?.items.map((r) => r.id)).toEqual(["s1"]));
    expect(result.current.session.user.id).toBe(seedUsers[0].id);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("leaves non-enzi storage keys alone", () => {
    localStorage.setItem("third-party", "keep");
    const { result } = renderHook(() => useResetDemoData(), {
      wrapper: ({ children }) => <AppProviders>{children}</AppProviders>,
    });
    act(() => result.current());
    expect(localStorage.getItem("third-party")).toBe("keep");
  });

  it("is safe to call twice in a row", () => {
    const { result } = renderHook(() => ({ reset: useResetDemoData(), session: useSession() }), {
      wrapper: ({ children }) => <AppProviders>{children}</AppProviders>,
    });
    act(() => {
      result.current.reset();
      result.current.reset();
    });
    expect(result.current.session.user.id).toBe(seedUsers[0].id);
  });
});
