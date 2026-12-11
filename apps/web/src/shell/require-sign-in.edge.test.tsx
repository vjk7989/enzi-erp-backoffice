// S1.20.2 edges: the console guard and sign out (ADR-030). Static export (ADR-029) means no server redirects.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";

import ConsoleLayout from "@/app/(console)/layout";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { USERS_KEY, readUsers, saveUsers } from "@/src/data/users";

import { nav } from "./nav";
import { RequireSignIn } from "./require-sign-in";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/today" }));

const WEB = process.cwd();
const CONSOLE = join(WEB, "app", "(console)");
const HANDHELD = join(WEB, "app", "(handheld)");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const rel = (p: string) => relative(WEB, p).split(sep).join("/");

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  replace.mockClear();
});

const SECRET = "console content";
const layout = () => render(<ConsoleLayout>{<p>{SECRET}</p>}</ConsoleLayout>);
const deactivate = (id: string) => saveUsers(readUsers().map((u) => (u.id === id ? { ...u, status: "inactive" as const } : u)));

describe("guard: signed out", () => {
  it("the console layout renders neither the page nor the shell and goes to /sign-in", () => {
    const { container } = layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Sujith|Signed in as/);
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it.each([
    ["an empty saved id", ""],
    ["an unknown saved id", "usr-ghost"],
    ["a prototype key as saved id", "__proto__"],
  ])("%s counts as signed out", (_, id) => {
    localStorage.setItem(SESSION_KEY, id);
    layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("no content flashes in the server HTML either, signed in or not", () => {
    expect(renderToString(<AppProviders><RequireSignIn><p>{SECRET}</p></RequireSignIn></AppProviders>)).not.toContain(SECRET);
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    expect(renderToString(<AppProviders><RequireSignIn><p>{SECRET}</p></RequireSignIn></AppProviders>)).not.toContain(SECRET);
  });

  it("every console route sits under the guarded layout, and every nav link has a route there", () => {
    const pages = walk(CONSOLE).filter((p) => p.endsWith(`${sep}page.tsx`));
    expect(pages.length).toBeGreaterThan(10);
    expect(readFileSync(join(CONSOLE, "layout.tsx"), "utf8")).toMatch(/<RequireSignIn>[\s\S]*<ConsoleShell>/);
    // nothing outside (console) and (handheld) but the sign-in page and the root redirect
    const top = readdirSync(join(WEB, "app")).filter((n) => statSync(join(WEB, "app", n)).isDirectory());
    expect(top.sort()).toEqual(["(console)", "(handheld)", "sign-in"]);
    for (const item of nav) {
      const dir = join(CONSOLE, ...item.href.split("/").filter(Boolean));
      const hasPage = existsSync(join(dir, "page.tsx")) || existsSync(join(CONSOLE, "[...slug]", "page.tsx"));
      expect(hasPage, item.href).toBe(true);
    }
    // no nested layout replaces the guard
    expect(walk(CONSOLE).filter((p) => p.endsWith(`${sep}layout.tsx`)).map(rel)).toEqual(["app/(console)/layout.tsx"]);
  });

  it("every handheld route sits under the one guarded /m layout, and no nested layout replaces the guard", () => {
    const pages = walk(HANDHELD).filter((p) => p.endsWith(`${sep}page.tsx`));
    expect(pages.length).toBeGreaterThan(0);
    for (const p of pages) expect(rel(p), rel(p)).toMatch(/^app\/\(handheld\)\/m\//);
    expect(walk(HANDHELD).filter((p) => p.endsWith(`${sep}layout.tsx`)).map(rel)).toEqual(["app/(handheld)/m/layout.tsx"]);
    expect(readFileSync(join(HANDHELD, "m", "layout.tsx"), "utf8")).toMatch(/<AppProviders strictSession>[\s\S]*<RequireSignIn>[\s\S]*<HandheldShell>/);
  });
});

describe("guard: signed in", () => {
  it("shows the shell and the page and does not redirect", () => {
    localStorage.setItem(SESSION_KEY, "usr-anil");
    layout();
    expect(screen.getByText(SECRET)).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a broken saved user list falls back to the seed and does not lock the person out", () => {
    localStorage.setItem(USERS_KEY, "{not json");
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    layout();
    expect(screen.getByText(SECRET)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("guard: a deactivated account", () => {
  it("is signed out on the next load: nothing shows and the page goes to /sign-in", () => {
    deactivate("usr-aditi");
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("is signed out on the next load: the saved session is cleared", async () => {
    deactivate("usr-aditi");
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    layout();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("switching the account back on later does not sign that person back in without a password", () => {
    deactivate("usr-aditi");
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    const first = layout();
    first.unmount();
    saveUsers(readUsers().map((u) => (u.id === "usr-aditi" ? { ...u, status: "active" as const } : u)));
    replace.mockClear();
    layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("switched off while the console is open: the content goes and the page goes to /sign-in", async () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    layout();
    expect(screen.getByText(SECRET)).toBeInTheDocument();
    act(() => deactivate("usr-aditi"));
    await waitFor(() => expect(screen.queryByText(SECRET)).not.toBeInTheDocument());
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });
});

describe("sign out", () => {
  it("from the user menu clears the session, hides the console and goes to /sign-in", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    layout();
    fireEvent.keyDown(screen.getByRole("button", { name: /Signed in as Farah Khan/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    await waitFor(() => expect(screen.queryByText(SECRET)).not.toBeInTheDocument());
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("after signing out a remount stays signed out", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    const first = layout();
    fireEvent.keyDown(screen.getByRole("button", { name: /Signed in as Farah Khan/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    first.unmount();
    replace.mockClear();
    layout();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/sign-in");
  });

  it("does not touch the user list or other saved data", async () => {
    localStorage.setItem("enzi:v1:requisitions", "[]");
    deactivate("usr-meera");
    const before = localStorage.getItem(USERS_KEY);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    layout();
    fireEvent.keyDown(screen.getByRole("button", { name: /Signed in as Farah Khan/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    expect(localStorage.getItem(USERS_KEY)).toBe(before);
    expect(localStorage.getItem("enzi:v1:requisitions")).toBe("[]");
  });
});

describe("static export: no server redirects", () => {
  it("there is no middleware and next.config has no redirects", () => {
    for (const p of ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"]) expect(existsSync(join(WEB, p)), p).toBe(false);
    const config = readdirSync(WEB).find((n) => /^next\.config\./.test(n));
    if (config) expect(readFileSync(join(WEB, config), "utf8")).not.toMatch(/redirects\s*\(|rewrites\s*\(/);
  });

  it("the guard, the console layout and the sign-in page use no server redirect or cookies", () => {
    for (const p of ["src/shell/require-sign-in.tsx", "app/(console)/layout.tsx", "app/(handheld)/m/layout.tsx", "app/sign-in/page.tsx", "src/data/session.tsx", "src/data/users.ts"]) {
      const src = readFileSync(join(WEB, p), "utf8");
      expect(src, p).not.toMatch(/\b(permanentRedirect|redirect)\s*\(/);
      expect(src, p).not.toMatch(/next\/headers|cookies\(\)/);
    }
    expect(readFileSync(join(WEB, "src/shell/require-sign-in.tsx"), "utf8")).toMatch(/^"use client";/);
  });
});
