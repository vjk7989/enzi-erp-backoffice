// E36.1 edges: the stored limits are loaded by the shells themselves.
// Do not import ./policies here: these tests prove that the shell brings the source in on its own.
import { policy } from "@enzi/domain/policy";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import HandheldLayout from "@/app/(handheld)/m/layout";
import { AppProviders } from "./providers";
import { SESSION_KEY } from "./session";
import { readUsers } from "./users";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/m" }));

const stamp = "2026-12-24T00:00:00.000Z";
const Probe = () => <p>{`returns for ${policy("selling.returnWindowDays")} days`}</p>;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("enzi:v1:policies", JSON.stringify([{ id: "selling.returnWindowDays", value: 21, createdAt: stamp, updatedAt: stamp }]));
});

it("the handheld shell uses the stored value, for a role that cannot change it", async () => {
  window.localStorage.setItem(SESSION_KEY, readUsers().find((u) => u.role === "warehouse" && u.status === "active")!.id);
  render(<HandheldLayout><Probe /></HandheldLayout>);
  expect(await screen.findByText("returns for 21 days")).toBeInTheDocument();
});

it("the desktop providers use the stored value", () => {
  render(<AppProviders><Probe /></AppProviders>);
  expect(screen.getByText("returns for 21 days")).toBeInTheDocument();
});
