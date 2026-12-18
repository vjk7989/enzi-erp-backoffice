// S2.1.2 edges: Stock → Locations list, detail and form, and the location seed (plan S2.1.2, ADR-030, ADR-032).
import { LocationSchema, type Location } from "@enzi/domain";
import { can, ROLES } from "@enzi/domain/access";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import locationSeed from "@/src/data/seed/locations.json";
import userSeed from "@/src/data/seed/users.json";
import { SESSION_KEY } from "@/src/data/session";
import { LocationDetail } from "./location-detail";
import { LocationForm } from "./location-form";
import { LocationsList } from "./locations-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

const seed = locationSeed as unknown as Location[];
const idFor = (role: string) => userSeed.find((u) => u.role === role)!.id;
const show = (userId: string, ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const as = (userId: string, ui: ReactElement) => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  return show(userId, ui);
};
const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya";
const READ_ONLY = "You can view this but not change it.";
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save location" }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** E3.6: a new India store needs a state and PIN before it saves. */
const placeInPune = async () => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "State" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Maharashtra (MH)" }));
  type("PIN code", "411001");
};

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

/* ---------- seed ---------- */

describe("location seed", () => {
  const warehouse = seed.find((l) => l.kind === "warehouse")!;
  const stores = seed.filter((l) => l.kind === "store");

  it("every location passes the schema, layout rules included (timestamps are added by the repository)", () => {
    const stamp = "2026-01-01T00:00:00.000Z";
    for (const l of seed) expect(LocationSchema.safeParse({ ...l, createdAt: stamp, updatedAt: stamp }).success, l.id).toBe(true);
  });

  it("has one warehouse with 3 zones and about 24 bins, each bin in one of its zones", () => {
    expect(seed.filter((l) => l.kind === "warehouse")).toHaveLength(1);
    expect(warehouse.zones).toHaveLength(3);
    expect(warehouse.bins!.length).toBeGreaterThanOrEqual(20);
    expect(warehouse.bins!.length).toBeLessThanOrEqual(30);
    const zones = new Set(warehouse.zones!.map((z) => z.code));
    for (const b of warehouse.bins!) expect(zones.has(b.zone), b.code).toBe(true);
  });

  it("warehouse bin codes are unique even ignoring letter case and spaces", () => {
    const codes = warehouse.bins!.map((b) => b.code.trim().toLowerCase());
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("every store has floor, backroom, returns and take-back zones", () => {
    expect(stores.length).toBeGreaterThan(0);
    for (const s of stores) {
      const kinds = (s.zones ?? []).map((z) => z.kind);
      for (const k of ["floor", "backroom", "returns", "take-back"]) expect(kinds, `${s.id} ${k}`).toContain(k);
    }
  });

  it("ids are unique", () => {
    expect(new Set(seed.map((l) => l.id)).size).toBe(seed.length);
  });

  it("Priya Nair is the store manager and her home location is the Mumbai Bandra store", () => {
    const priya = userSeed.find((u) => u.name === "Priya Nair")!;
    expect(priya.role).toBe("store");
    const home = seed.find((l) => l.id === (priya as { locationId?: string }).locationId);
    expect(home?.kind).toBe("store");
    expect(home?.name).toMatch(/Mumbai/);
    expect(home?.name).toMatch(/Bandra/);
  });

  it("every user's home location exists", () => {
    for (const u of userSeed as { id: string; locationId?: string }[]) {
      if (u.locationId !== undefined) expect(seed.some((l) => l.id === u.locationId), u.id).toBe(true);
    }
  });
});

/* ---------- list ---------- */

describe("Locations list: kind chips and search", () => {
  const count = (kind?: string) => seed.filter((l) => !kind || l.kind === kind).length;

  it.each([
    ["All", undefined],
    ["Warehouse", "warehouse"],
    ["Stores", "store"],
    ["Factories", "factory"],
    ["Mills", "mill"],
    ["Offices", "office"],
  ])("chip %s shows only that kind", async (chip, kind) => {
    as(FOUNDER, <LocationsList />);
    await screen.findByRole("link", { name: "Bhiwandi warehouse" });
    fireEvent.click(screen.getByRole("radio", { name: chip }));
    expect(await screen.findByText(`${count(kind)} of ${seed.length} locations`)).toBeInTheDocument();
    const shown = seed.filter((l) => !kind || l.kind === kind);
    for (const l of seed) {
      expect(!!screen.queryByRole("link", { name: l.name }), l.name).toBe(shown.includes(l));
    }
  });

  it("search is case-insensitive and matches the city", async () => {
    as(FOUNDER, <LocationsList />);
    const box = await screen.findByRole("searchbox", { name: "Search the table" });
    fireEvent.change(box, { target: { value: "BANDRA" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Bhiwandi warehouse" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Mumbai Bandra store" })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "delhi" } });
    expect(await screen.findByRole("link", { name: "Delhi Khan Market store" })).toBeInTheDocument();
  });

  it("chip and search combine: Stores + 'mumbai' leaves the head office out", async () => {
    as(FOUNDER, <LocationsList />);
    await screen.findByRole("link", { name: "Bhiwandi warehouse" });
    fireEvent.click(screen.getByRole("radio", { name: "Stores" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "mumbai" } });
    await waitFor(() => expect(screen.getByRole("link", { name: "Mumbai Bandra store" })).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "ENZI head office Mumbai" })).not.toBeInTheDocument();
  });

  it("a search that matches nothing says so", async () => {
    as(FOUNDER, <LocationsList />);
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search the table" }), { target: { value: "zzzz-nothing" } });
    expect(await screen.findByText("No location matches these filters.")).toBeInTheDocument();
  });

  it("a whitespace-only search does not hide every row", async () => {
    as(FOUNDER, <LocationsList />);
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search the table" }), { target: { value: "   " } });
    await waitFor(() => expect(screen.queryByText("No location matches these filters.")).not.toBeInTheDocument());
  });

  it("rows link to /stock/locations/view?id=", async () => {
    as(FOUNDER, <LocationsList />);
    expect(await screen.findByRole("link", { name: "Mumbai Bandra store" })).toHaveAttribute("href", "/stock/locations/view?id=loc-store-bandra");
  });

  it.each(ROLES.map((r) => [r.id, can({ role: r.id }, "location.manage")] as const))("%s: 'New location' shown = %s", async (role, ok) => {
    as(idFor(role), <LocationsList />);
    await screen.findByRole("link", { name: "Bhiwandi warehouse" });
    expect(!!screen.queryByRole("link", { name: "New location" })).toBe(ok);
  });
});

/* ---------- detail ---------- */

describe("Location detail", () => {
  it("a location with no zones shows both empty tables", async () => {
    as(FOUNDER, <LocationDetail id="loc-hq" />);
    await screen.findByRole("heading", { level: 1, name: "ENZI head office Mumbai" });
    expect(screen.getByText("0 zones")).toBeInTheDocument();
    expect(screen.getByText("0 bins")).toBeInTheDocument();
    expect(screen.getByText("This location has no zones.")).toBeInTheDocument();
    expect(screen.getByText("This location has no bins.")).toBeInTheDocument();
  });

  it("the bins table names each bin's zone, not just its code", async () => {
    as(FOUNDER, <LocationDetail id="loc-bhiwandi" />);
    const cell = await screen.findByRole("cell", { name: "R-01-01" });
    const row = cell.closest("tr")!;
    expect(within(row).getByText("Returns and inspection")).toBeInTheDocument();
  });

  it.each(ROLES.map((r) => [r.id, can({ role: r.id }, "location.manage")] as const))("%s: 'Edit location' shown = %s", async (role, ok) => {
    as(idFor(role), <LocationDetail id="loc-bhiwandi" />);
    await screen.findByRole("heading", { level: 1, name: "Bhiwandi warehouse" });
    expect(!!screen.queryByRole("link", { name: "Edit location" })).toBe(ok);
  });

  it("the store manager at her home store sees its four zones, read-only", async () => {
    as(PRIYA, <LocationDetail id="loc-store-bandra" />);
    await screen.findByRole("heading", { level: 1, name: "Mumbai Bandra store" });
    const kinds = screen.getAllByRole("cell").map((c) => c.textContent);
    for (const kind of ["floor", "backroom", "returns", "take-back"]) expect(kinds).toContain(kind);
    expect(screen.queryByRole("link", { name: "Edit location" })).not.toBeInTheDocument();
  });
});

/* ---------- form ---------- */

describe("Location form: read-only without location.manage", () => {
  const without = ROLES.filter((r) => !can({ role: r.id }, "location.manage")).map((r) => r.id);

  it("only the founder has location.manage", () => {
    expect(ROLES.filter((r) => can({ role: r.id }, "location.manage")).map((r) => r.id)).toEqual(["founder"]);
  });

  it.each(without)("%s: new and edit show the sentence and no form", async (role) => {
    const { unmount } = as(idFor(role), <LocationForm />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.getByText("Only the founder keeps the locations.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add zone" })).not.toBeInTheDocument();
    unmount();
    show(idFor(role), <LocationForm id="loc-store-bandra" />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByLabelText("Location name")).not.toBeInTheDocument();
  });

  it("the read-only sentence links back to the list", async () => {
    as(idFor("auditor"), <LocationForm />);
    expect(await screen.findByRole("link", { name: "Back to locations" })).toHaveAttribute("href", "/stock/locations");
  });
});

describe("Location form: zones and bins", () => {
  it("removing a zone that still has bins refuses the save and keeps the stored layout", async () => {
    as(FOUNDER, <LocationForm id="loc-bhiwandi" />);
    await screen.findByLabelText("Zone 1 code");
    expect(screen.getByLabelText("Zone 1 code")).toHaveValue("A");
    fireEvent.click(screen.getByRole("button", { name: "Remove zone 1" }));
    save();
    const errors = await screen.findAllByText(/is in a zone that does not exist/);
    const inA = seed.find((l) => l.id === "loc-bhiwandi")!.bins!.filter((b) => b.zone === "A").length;
    expect(errors).toHaveLength(inA);
    expect(push).not.toHaveBeenCalled();
  });

  it("after a refused save the warehouse still has 3 zones", async () => {
    as(FOUNDER, <LocationForm id="loc-bhiwandi" />);
    await screen.findByLabelText("Zone 1 code");
    fireEvent.click(screen.getByRole("button", { name: "Remove zone 1" }));
    save();
    await screen.findAllByText(/is in a zone that does not exist/);
    const { unmount } = show(FOUNDER, <LocationDetail id="loc-bhiwandi" />);
    expect(await screen.findByText("3 zones")).toBeInTheDocument();
    unmount();
  });

  it("a zone with no bins can be removed and the location saves", async () => {
    as(FOUNDER, <LocationForm id="loc-store-bandra" />);
    await screen.findByLabelText("Zone 4 code");
    fireEvent.click(screen.getByRole("button", { name: "Remove zone 4" }));
    expect(screen.queryByLabelText("Zone 4 code")).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/locations/view?id=loc-store-bandra"));
  });

  it("a new location with no zones and no bins saves", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune office");
    await placeInPune();
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/locations\/view\?id=./)));
  });

  it("a blank or whitespace name is refused", async () => {
    as(FOUNDER, <LocationForm />);
    await screen.findByLabelText("Location name");
    type("Location name", "   ");
    save();
    await waitFor(() => expect(screen.getByLabelText("Location name")).toHaveAccessibleDescription(/./));
    expect(push).not.toHaveBeenCalled();
  });

  it("a bin added before any zone exists cannot be saved", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune store");
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    type("Bin 1 code", "P-01");
    save();
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
  });

  it("whitespace-only zone and bin codes are refused with their messages", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune store");
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    type("Zone 1 code", "   ");
    type("Zone 1 name", "Floor");
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    type("Bin 1 code", "  ");
    save();
    expect(await screen.findByText("Enter a zone code")).toBeInTheDocument();
    expect(screen.getByText("Enter a bin code")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("a zone code typed with spaces round it still holds the bin added to it", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune store");
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    type("Zone 1 code", " FLOOR ");
    type("Zone 1 name", "Shop floor");
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    type("Bin 1 code", "F-01");
    await placeInPune();
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/stock\/locations\/view\?id=./)));
  });

  it("two bin codes that differ only by letter case are refused", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune store");
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    type("Zone 1 code", "FLOOR");
    type("Zone 1 name", "Shop floor");
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    fireEvent.click(screen.getByRole("button", { name: "Add bin" }));
    type("Bin 1 code", "F-01");
    type("Bin 2 code", "f-01");
    save();
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
  });

  it("fixing the errors clears them and saves", async () => {
    as(FOUNDER, <LocationForm />);
    type("Location name", "Pune store");
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    type("Zone 1 code", "   ");
    type("Zone 1 name", "Floor");
    save();
    expect(await screen.findByText("Enter a zone code")).toBeInTheDocument();
    type("Zone 1 code", "FLOOR");
    await placeInPune();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(screen.queryByText("Enter a zone code")).not.toBeInTheDocument();
  });
});
