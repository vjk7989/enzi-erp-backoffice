import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import SettingsPage from "./page";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast }));

describe("Settings page", () => {
  beforeEach(() => {
    localStorage.clear();
    toast.mockClear();
  });

  it("asks before resetting, and resets the demo user and data after the confirm", async () => {
    localStorage.setItem(SESSION_KEY, "usr-aditi");
    localStorage.setItem("enzi:v1:requisitions", "[]");
    render(<SettingsPage />, { wrapper: AppProviders });
    expect(screen.getByText(/You are using the console as Aditi Rao/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    expect(await screen.findByText("Reset the demo data?")).toBeInTheDocument();
    expect(localStorage.getItem("enzi:v1:requisitions")).toBe("[]");

    fireEvent.click(screen.getByRole("button", { name: "Reset the demo data" }));
    await waitFor(() => expect(screen.getByText(/You are using the console as Sujith/)).toBeInTheDocument());
    expect(localStorage.getItem("enzi:v1:requisitions")).toBeNull();
    expect(toast).toHaveBeenCalledWith("The demo data is back to its starting point.");
  });

  it("keeping it changes nothing", async () => {
    localStorage.setItem("enzi:v1:requisitions", "[]");
    render(<SettingsPage />, { wrapper: AppProviders });
    fireEvent.click(screen.getByRole("button", { name: "Reset demo data" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
    expect(localStorage.getItem("enzi:v1:requisitions")).not.toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });
});
