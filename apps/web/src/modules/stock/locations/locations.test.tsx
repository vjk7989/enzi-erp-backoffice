import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { LocationDetail } from "./location-detail";
import { LocationForm } from "./location-form";
import { LocationsList } from "./locations-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

const as = (userId: string, ui: ReactElement) => {
  resetAll();
  push.mockClear();
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const founder = "usr-sujith";
const READ_ONLY = "You can view this but not change it.";

describe("Locations list", () => {
  it("lists every kind, filters by kind chip and searches", async () => {
    as(founder, <LocationsList />);
    expect(await screen.findByRole("link", { name: "Bhiwandi warehouse" })).toHaveAttribute("href", "/stock/locations/view?id=loc-bhiwandi");
    expect(screen.getByRole("link", { name: "Shree Textiles Surat" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New location" })).toHaveAttribute("href", "/stock/locations/new");
    fireEvent.click(screen.getByRole("radio", { name: "Stores" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Shree Textiles Surat" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Mumbai Bandra store" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Bhiwandi warehouse" })).not.toBeInTheDocument();
  });
  it("hides New location from a store manager", async () => {
    as("usr-priya", <LocationsList />);
    await screen.findByRole("link", { name: "Bhiwandi warehouse" });
    expect(screen.queryByRole("link", { name: "New location" })).not.toBeInTheDocument();
  });
});

describe("Location detail", () => {
  it("shows the warehouse zones and its 24 bins", async () => {
    as(founder, <LocationDetail id="loc-bhiwandi" />);
    await screen.findByRole("heading", { level: 1, name: "Bhiwandi warehouse" });
    expect(screen.getByText("3 zones")).toBeInTheDocument();
    expect(screen.getByText("24 bins")).toBeInTheDocument();
    expect(screen.getByText("A-01-03")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit location" })).toHaveAttribute("href", "/stock/locations/edit?id=loc-bhiwandi");
  });
  it("shows a store's four zones and no edit link for a store manager", async () => {
    as("usr-priya", <LocationDetail id="loc-store-bandra" />);
    await screen.findByRole("heading", { level: 1, name: "Mumbai Bandra store" });
    expect(screen.getByText("4 zones")).toBeInTheDocument();
    expect(screen.getByText("Take-back", { selector: "td" })).toBeInTheDocument();
    expect(screen.getByText("0 bins")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit location" })).not.toBeInTheDocument();
  });
  it("says so for an unknown location", async () => {
    as(founder, <LocationDetail id="nope" />);
    expect(await screen.findByText("We could not find this location.")).toBeInTheDocument();
  });
});

describe("Location form", () => {
  it("is read-only for a role without location.manage", async () => {
    for (const id of ["usr-priya", "usr-aditi", "usr-rajesh", "usr-anil"]) {
      const { unmount } = as(id, <LocationForm id="loc-bhiwandi" />);
      expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save location" })).not.toBeInTheDocument();
      unmount();
    }
  });
  it("requires a name and a country", async () => {
    as(founder, <LocationForm />);
    fireEvent.change(await screen.findByLabelText("Country"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    expect(await screen.findAllByText(/Too small|required|Enter/i)).not.toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });
  it("rejects a duplicate bin code and a bin in a missing zone, then saves a valid layout", async () => {
    as(founder, <LocationForm />);
    fireEvent.change(await screen.findByLabelText("Location name"), { target: { value: "Pune store" } });
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    fireEvent.change(screen.getByLabelText("Zone 1 code"), { target: { value: "FLOOR" } });
    fireEvent.change(screen.getByLabelText("Zone 1 name"), { target: { value: "Shop floor" } });
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    fireEvent.change(screen.getByLabelText("Bin 1 code"), { target: { value: "F-01" } });
    fireEvent.change(screen.getByLabelText("Bin 2 code"), { target: { value: "F-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    expect(await screen.findByText("Bin F-01 is used twice")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove bin 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove zone 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    expect(await screen.findByText("Bin F-01 is in a zone that does not exist")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove bin 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/locations\/view\?id=/)));
  });
  it("edits an existing location and keeps its bins", async () => {
    as(founder, <LocationForm id="loc-bhiwandi" />);
    const city = await screen.findByLabelText("City");
    expect(city).toHaveValue("Bhiwandi");
    expect(screen.getByLabelText("Bin 24 code")).toHaveValue("R-01-04");
    fireEvent.change(city, { target: { value: "Thane" } });
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/locations/view?id=loc-bhiwandi"));
  });
});
