// E3.6 edges: location state, PIN and derived GSTIN (epic E3 §2.1 R6-R7, §4.4; ADR-075 drops the state lock).
import { gstinCheckChar } from "@enzi/domain/sales/gst";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { gstinRepo } from "@/src/modules/settings/gstins/data";
import { locationRepo } from "./data";
import { LocationDetail } from "./location-detail";
import { LocationForm } from "./location-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

const STATE_MSG = "Choose the state this site is in.";
const PIN_MSG = "Enter the 6-digit PIN code, like 400050.";
const KL_MSG = "ENZI India has no GSTIN for Kerala. Add one in Settings, GSTINs first.";

const as = (ui: ReactElement) => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return render(ui, { wrapper: AppProviders });
};
const choose = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save location" }));
const saved = async (name: string) => (await locationRepo.list({ pageSize: 10_000 })).items.find((l) => l.name === name);
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("E3.6 form: fields only where a GSTIN is needed (AC1)", () => {
  it("a store switched to mill hides State and PIN and saves both undefined", async () => {
    as(<LocationForm />);
    type("Location name", "Tiruppur mill");
    await choose("State", "Maharashtra (MH)");
    type("PIN code", "411001");
    await choose("Kind", "mill");
    expect(screen.queryByLabelText("State")).not.toBeInTheDocument();
    expect(screen.queryByText(/GSTIN/)).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const loc = await saved("Tiruppur mill");
    expect(loc?.kind).toBe("mill");
    expect(loc?.state).toBeUndefined();
    expect(loc?.pin).toBeUndefined();
  });

  it("a store moved out of India hides State and PIN and saves both undefined", async () => {
    as(<LocationForm />);
    type("Location name", "Orchard store");
    await choose("State", "Kerala (KL)");
    type("PIN code", "12");
    type("Country", "Singapore");
    expect(screen.queryByLabelText("PIN code")).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const loc = await saved("Orchard store");
    expect(loc).toMatchObject({ country: "Singapore" });
    expect(loc?.state).toBeUndefined();
    expect(loc?.pin).toBeUndefined();
  });

  it.each(["warehouse", "office"])("a %s needs a state and PIN like a store, then saves them", async (kind) => {
    as(<LocationForm />);
    type("Location name", `Pune ${kind}`);
    await choose("Kind", kind);
    save();
    expect(await screen.findByText(STATE_MSG)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    await choose("State", "Maharashtra (MH)");
    type("PIN code", "411001");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await saved(`Pune ${kind}`)).toMatchObject({ kind, state: "MH", pin: "411001" });
  });
});

describe("E3.6 form: PIN boundaries (R7 ^[1-9]\\d{5}$)", () => {
  it.each([
    ["a leading 0", "011001"],
    ["5 digits", "41100"],
    ["7 digits", "4110011"],
    ["a letter", "41100A"],
  ])("refuses a PIN with %s", async (_why, pin) => {
    as(<LocationForm />);
    type("Location name", "Pune store");
    await choose("State", "Maharashtra (MH)");
    type("PIN code", pin);
    save();
    expect(await screen.findByText(PIN_MSG)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("accepts the lowest PIN 100000 and trims spaces round a PIN", async () => {
    as(<LocationForm />);
    type("Location name", "Low PIN store");
    await choose("State", "Maharashtra (MH)");
    type("PIN code", " 100000 ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await saved("Low PIN store")).toMatchObject({ pin: "100000" });
  });
});

describe("E3.6 form: refusals per field (AC3, ADR-075)", () => {
  it("no state and a bad PIN refuse both fields; a good PIN in Kerala shows only the no-GSTIN sentence", async () => {
    as(<LocationForm />);
    type("Location name", "Kochi store");
    type("PIN code", "68200");
    save();
    expect(await screen.findByText(STATE_MSG)).toBeInTheDocument();
    expect(screen.getByText(PIN_MSG)).toBeInTheDocument();
    await settle();
    expect(push).not.toHaveBeenCalled();

    await choose("State", "Kerala (KL)");
    save();
    expect(await screen.findByText(PIN_MSG)).toBeInTheDocument();
    expect(screen.queryByText(STATE_MSG)).not.toBeInTheDocument();
    expect(screen.queryByText(KL_MSG)).not.toBeInTheDocument();

    type("PIN code", "682001");
    save();
    expect(await screen.findByText(KL_MSG)).toBeInTheDocument();
    expect(screen.queryByText(PIN_MSG)).not.toBeInTheDocument();
    await settle();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("E3.6 form: GSTIN line and editing (no state lock, ADR-075)", () => {
  it("the GSTIN line follows the state as it changes", async () => {
    as(<LocationForm />);
    expect(await screen.findByText("Choose a state to see its GSTIN.")).toBeInTheDocument();
    await choose("State", "Maharashtra (MH)");
    expect(screen.getByText("27AAEZD1234A1Z5 (Maharashtra)")).toBeInTheDocument();
    await choose("State", "Kerala (KL)");
    expect(screen.getByText("No GSTIN for Kerala yet")).toBeInTheDocument();
    expect(screen.queryByText(/27AAEZD1234A1Z5/)).not.toBeInTheDocument();
    await choose("State", "Delhi (DL)");
    expect(screen.getByText("07AAEZD1234A1Z6 (Delhi)")).toBeInTheDocument();
  });

  it("editing Bandra: State is not locked, PIN changes and saves", async () => {
    as(<LocationForm id="loc-store-bandra" />);
    expect(await screen.findByText("27AAEZD1234A1Z5 (Maharashtra)")).toBeInTheDocument();
    expect(screen.getByLabelText("PIN code")).toHaveValue("400050");
    expect(screen.getByRole("combobox", { name: "State" })).toBeEnabled();
    expect(screen.getByLabelText("Country")).toBeEnabled();
    expect(screen.queryByText("A site's state cannot change. Add a new site instead.")).not.toBeInTheDocument();
    type("PIN code", "400052");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/stock/locations/view?id=loc-store-bandra"));
    expect(await locationRepo.get("loc-store-bandra")).toMatchObject({ state: "MH", pin: "400052" });
  });

  it("editing Bandra: moving it to Delhi shows and saves the Delhi GSTIN", async () => {
    as(<LocationForm id="loc-store-bandra" />);
    await screen.findByText("27AAEZD1234A1Z5 (Maharashtra)");
    await choose("State", "Delhi (DL)");
    expect(screen.getByText("07AAEZD1234A1Z6 (Delhi)")).toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await locationRepo.get("loc-store-bandra")).toMatchObject({ state: "DL" });
  });

  it("a GSTIN newly added for Gujarat makes a Gujarat store saveable", async () => {
    resetAll();
    localStorage.clear();
    await gstinRepo.create({
      gstin: `24AAEZD1234A1Z${gstinCheckChar("24AAEZD1234A1Z")}`,
      state: "GJ",
      stateCode: "24",
      legalName: "ENZI Gujarat Pvt Ltd",
      address: "Ring Road, Surat, Gujarat",
    } as never);
    push.mockClear();
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<LocationForm />, { wrapper: AppProviders });
    type("Location name", "Surat store");
    await choose("State", "Gujarat (GJ)");
    expect(await screen.findByText(/^24AAEZD1234A1Z. \(Gujarat\)$/)).toBeInTheDocument();
    type("PIN code", "395007");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await saved("Surat store")).toMatchObject({ state: "GJ", pin: "395007" });
  });
});

describe("E3.6 detail (AC5)", () => {
  it("an India store with a state but no PIN shows PIN code Not set and its GSTIN", async () => {
    resetAll();
    localStorage.clear();
    const loc = await locationRepo.create({ name: "No PIN store", kind: "store", country: "India", state: "MH" } as never);
    localStorage.setItem(SESSION_KEY, "usr-sujith");
    render(<LocationDetail id={loc.id} />, { wrapper: AppProviders });
    await screen.findByRole("heading", { level: 1, name: "No PIN store" });
    expect(await screen.findByText("27AAEZD1234A1Z5")).toBeInTheDocument();
    expect(screen.getByText("Maharashtra (MH)")).toBeInTheDocument();
    expect(screen.getByText("PIN code").nextElementSibling ?? screen.getByText("PIN code").parentElement).toHaveTextContent("Not set");
  });
});
