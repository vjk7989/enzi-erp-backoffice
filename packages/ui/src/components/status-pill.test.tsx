import { render, screen } from "@testing-library/react";

import { CountBadge, StatusPill } from "./status-pill";
import { statusTone } from "./status-tones";

describe("StatusPill", () => {
  it("renders its text with the tone classes", () => {
    render(<StatusPill tone="amber">Held</StatusPill>);
    expect(screen.getByText("Held")).toHaveClass("bg-status-amber", "text-status-amber-foreground");
  });

  it("unknown tone falls back to neutral", () => {
    render(<StatusPill tone={"bogus" as unknown as "amber"}>X</StatusPill>);
    expect(screen.getByText("X")).toHaveClass("bg-status-neutral");
  });

  it("maps states to tones, unknown to neutral", () => {
    expect(statusTone("Partly received")).toBe("amber");
    expect(statusTone("rejected")).toBe("red");
    expect(statusTone("constructor")).toBe("neutral");
  });

  it("CountBadge renders the number", () => {
    render(<CountBadge>3</CountBadge>);
    expect(screen.getByText("3")).toHaveClass("bg-primary");
  });
});
