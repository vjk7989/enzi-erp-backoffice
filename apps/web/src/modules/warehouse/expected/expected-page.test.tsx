import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpectedPage } from "./expected-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 10));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("expected arrivals page", () => {
  it("lists the seeded shipments with the CSV button", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ExpectedPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("ISH-000001")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download as CSV" })).toBeTruthy();
  });
});
