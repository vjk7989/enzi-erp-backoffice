import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { locationRepo } from "./data";
import { LocationDetail } from "./location-detail";
import { LocationForm } from "./location-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

const as = (ui: ReactElement) => {
  resetAll();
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

describe("Location form: state, PIN and GSTIN", () => {
  it("saves a Pune store in Maharashtra and shows its GSTIN", async () => {
    as(<LocationForm />);
    type("Location name", "Pune store");
    await choose("State", "Maharashtra (MH)");
    type("PIN code", "411001");
    expect(screen.getByText("27AAEZD1234A1Z5 (Maharashtra)")).toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await locationRepo.list({ pageSize: 10_000 })).items.find((l) => l.name === "Pune store");
    expect(saved).toMatchObject({ state: "MH", pin: "411001" });
  });
  it("refuses a missing state, saving nothing", async () => {
    as(<LocationForm />);
    type("Location name", "Pune store");
    type("PIN code", "411001");
    save();
    expect(await screen.findByText("Choose the state this site is in.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
  it("refuses a bad PIN", async () => {
    as(<LocationForm />);
    type("Location name", "Pune store");
    await choose("State", "Maharashtra (MH)");
    type("PIN code", "41100");
    save();
    expect(await screen.findByText("Enter the 6-digit PIN code, like 400050.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
  it("refuses Kerala, which has no GSTIN", async () => {
    as(<LocationForm />);
    type("Location name", "Kochi store");
    await choose("State", "Kerala (KL)");
    type("PIN code", "682001");
    expect(screen.getByText("No GSTIN for Kerala yet")).toBeInTheDocument();
    save();
    expect(await screen.findByText("ENZI India has no GSTIN for Kerala. Add one in Settings, GSTINs first.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
  it("hides the fields for a mill and for another country", async () => {
    as(<LocationForm />);
    await screen.findByLabelText("State");
    await choose("Kind", "mill");
    expect(screen.queryByLabelText("State")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("PIN code")).not.toBeInTheDocument();
    await choose("Kind", "store");
    expect(screen.getByLabelText("PIN code")).toBeInTheDocument();
    type("Country", "Singapore");
    expect(screen.queryByLabelText("PIN code")).not.toBeInTheDocument();
  });
});

describe("Location detail: state, PIN and GSTIN", () => {
  it("shows them for an India store", async () => {
    as(<LocationDetail id="loc-store-bandra" />);
    await screen.findByRole("heading", { level: 1, name: "Mumbai Bandra store" });
    expect(await screen.findByText("27AAEZD1234A1Z5")).toBeInTheDocument();
    expect(screen.getByText("State")).toBeInTheDocument();
    expect(screen.getByText("PIN code")).toBeInTheDocument();
  });
  it("shows none for a mill", async () => {
    as(<LocationDetail id="loc-shree" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("PIN code")).not.toBeInTheDocument();
  });
});
