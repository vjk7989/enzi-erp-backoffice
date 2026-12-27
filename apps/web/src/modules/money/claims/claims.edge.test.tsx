/** Edge tests for E33.7: the claim card and the Claims page. */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { ClaimInput } from "@enzi/domain/finance/claim";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { ClaimCard } from "./claim-card";
import { claimRepo, closeClaimNow, raiseClaimNow, recoverClaimNow } from "./data";
import { ClaimList } from "./list";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: "2026-12-10T09:00:00.000Z" };
const TODAY = "2026-12-10";
const NOTE = /match it to this entry\. Do not post the bank line to 4200 a second time/;
const receipt: ClaimInput = { source: { type: "receipt", id: "rcp-000018" }, companyId: "co-sg", against: "Blue Freight", about: "20 kg short", currency: "EUR", value: 400 };
const parcel: ClaimInput = { source: { type: "parcel", id: "shp-seed-01" }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 };
const incoming: ClaimInput = { source: { type: "incoming-shipment", id: "ish 1" }, companyId: "co-sg", against: "=Sea Insurer", about: "Never came", currency: "EUR", value: 100.1 };

const origCreate = URL.createObjectURL;
const origRevoke = URL.revokeObjectURL;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = origCreate;
  URL.revokeObjectURL = origRevoke;
});

const showCard = (user: string, input = receipt) => {
  localStorage.setItem(SESSION_KEY, user);
  const { source, ...suggestion } = input;
  return render(
    <AppProviders>
      <ClaimCard source={source} suggestion={suggestion} />
    </AppProviders>,
  );
};
const showList = (user: string) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(
    <AppProviders>
      <ClaimList />
    </AppProviders>,
  );
};
const button = (name: string) => screen.queryByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));

describe("claim card: who sees which button (AC3)", () => {
  it("only finance and the founder see the money buttons on an open claim", async () => {
    await raiseClaimNow(parcel, founder);
    for (const [user, sees] of [["usr-sujith", true], ["usr-farah", true], ["usr-aditi", false], ["usr-rajesh", false], ["usr-neha", false], ["usr-anil", false]] as const) {
      const { unmount } = showCard(user, parcel);
      await screen.findByText("CLM-000001");
      expect([button("Record money") !== null, button("Close without money") !== null, button("Raise a claim")], user).toEqual([sees, sees, null]);
      unmount();
    }
  });

  it("who may raise depends on the source: buying roles for a receipt, parcel roles for a parcel", async () => {
    for (const [user, input, may] of [["usr-aditi", receipt, true], ["usr-rajesh", receipt, false], ["usr-anil", receipt, false], ["usr-rajesh", parcel, true], ["usr-neha", parcel, true], ["usr-farah", parcel, false]] as const) {
      const { unmount } = showCard(user, input);
      await screen.findByText("No claim is open.");
      expect(button("Raise a claim") !== null, `${user} ${input.source.type}`).toBe(may);
      unmount();
    }
  });
});

describe("claim card: refusals and what it says", () => {
  it("an emptied value or carrier is refused in the dialog and nothing is saved", async () => {
    showCard("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Raise a claim" }));
    fireEvent.change(dialog().getByLabelText("Value claimed (EUR)"), { target: { value: "" } });
    fireEvent.click(dialog().getByRole("button", { name: "Save claim" }));
    expect(await dialog().findByRole("alert")).toHaveTextContent(/above zero/);
    fireEvent.change(dialog().getByLabelText("Value claimed (EUR)"), { target: { value: "400" } });
    fireEvent.change(dialog().getByLabelText(/^Against/), { target: { value: "   " } });
    fireEvent.click(dialog().getByRole("button", { name: "Save claim" }));
    await waitFor(() => expect(dialog().getByRole("alert")).toHaveTextContent(/who the claim is against/));
    expect((await claimRepo.list({})).total).toBe(0);
  });

  it("one cent more than claimed and a date of tomorrow are refused; the full value today is taken and shows the bank note", async () => {
    await raiseClaimNow(receipt, founder);
    showCard("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Record money" }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    const amount = dialog().getByLabelText("Amount that came (EUR)");
    const on = dialog().getByLabelText("Date it came");
    const save = () => fireEvent.click(dialog().getByRole("button", { name: "Save money" }));
    expect(on).toHaveValue(TODAY);

    fireEvent.change(amount, { target: { value: "400.01" } });
    save();
    expect(await dialog().findByRole("alert")).toHaveTextContent(/At most €400\.00/);
    fireEvent.change(amount, { target: { value: "400" } });
    fireEvent.change(on, { target: { value: "2026-12-11" } });
    save();
    await waitFor(() => expect(dialog().getByRole("alert")).toHaveTextContent(/after today/));
    expect(await claimRepo.get("clm-000001")).toMatchObject({ status: "open" });

    fireEvent.change(on, { target: { value: TODAY } });
    save();
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    expect(await claimRepo.get("clm-000001")).toMatchObject({ status: "recovered", recovered: { amount: 400, on: TODAY } });
    expect([button("Record money"), button("Close without money"), button("Raise a claim")]).toEqual([null, null, null]);
  });

  it("closing needs a reason; then the card says why and a new claim can be raised, without the bank note", async () => {
    await raiseClaimNow(receipt, founder);
    showCard("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Close without money" }));
    fireEvent.change(dialog().getByLabelText("Your reason"), { target: { value: "  " } });
    fireEvent.click(dialog().getByRole("button", { name: "Close claim" }));
    expect(await dialog().findByRole("alert")).toBeInTheDocument();
    expect(await claimRepo.get("clm-000001")).toMatchObject({ status: "open" });
    fireEvent.change(dialog().getByLabelText("Your reason"), { target: { value: "Too late to claim" } });
    fireEvent.click(dialog().getByRole("button", { name: "Close claim" }));
    expect(await screen.findByText(/CLM-000001 was closed without money: Too late to claim/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Raise a claim" })).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("a claim on a parcel with the same id as this receipt is not shown on the receipt", async () => {
    await raiseClaimNow({ ...parcel, source: { type: "parcel", id: receipt.source.id } }, founder);
    showCard("usr-farah");
    expect(await screen.findByText("No claim is open.")).toBeInTheDocument();
    expect(screen.queryByText("CLM-000001")).not.toBeInTheDocument();
  });
});

describe("Claims page", () => {
  /** CLM-000001 raised at 00:30 on 8 December in India, so two days old on the 10th. */
  const three = async () => {
    vi.setSystemTime(new Date("2026-12-07T19:00:00Z"));
    await raiseClaimNow(receipt, founder);
    vi.setSystemTime(new Date("2026-12-10T09:00:00Z"));
    await raiseClaimNow(parcel, founder);
    await raiseClaimNow(incoming, founder);
    await recoverClaimNow("clm-000001", { amount: 350, on: TODAY }, founder);
    await closeClaimNow("clm-000002", "Not insured", founder);
  };
  const rowOf = async (number: string) => within((await screen.findByText(number)).closest("tr")!);

  it("links each source, shows an age only while open and has no money buttons", async () => {
    await three();
    showList("usr-farah");
    const first = await rowOf("CLM-000001");
    expect(await first.findByRole("link", { name: "Receipt GRN-000018" })).toHaveAttribute("href", "/buying/receipts/view?id=rcp-000018");
    expect(first.getAllByRole("cell").map((c) => c.textContent)).toEqual(["CLM-000001", "Blue Freight", "Receipt GRN-000018", "€400.00", "€350.00", "", "Recovered"]);
    expect((await rowOf("CLM-000002")).getAllByRole("cell")[5]).toHaveTextContent(/^$/);
    expect(await (await rowOf("CLM-000002")).findByRole("link", { name: "Parcel SHP-000001" })).toHaveAttribute("href", "/selling/shipments/view?id=shp-seed-01");
    const third = await rowOf("CLM-000003");
    expect(third.getByRole("link", { name: "Incoming shipment" }).getAttribute("href")).toMatch(/\/buying\/shipments\/view\?id=ish(%20|\+)1$/);
    expect(third.getAllByRole("cell")[5]).toHaveTextContent(/^0$/);
    expect(button("Record money")).toBeNull();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("counts the age of an open claim in local days: raised at 00:30 on the 8th in India, 2 days on the 10th", async () => {
    vi.setSystemTime(new Date("2026-12-07T19:00:00Z"));
    await raiseClaimNow(receipt, founder);
    vi.setSystemTime(new Date("2026-12-10T09:00:00Z"));
    showList("usr-farah");
    expect((await rowOf("CLM-000001")).getAllByRole("cell")[5]).toHaveTextContent(/^2$/);
  });

  it("totals per currency, never added across, and follows the chip", async () => {
    await three();
    showList("usr-anil");
    // 400.00 + 100.10 = 500.10 euro; the rupees stay apart.
    const all = (await screen.findAllByText(/3 of 3 claims/))[0]!;
    expect(all).toHaveTextContent("€500.10");
    expect(all).toHaveTextContent("₹2,100.00");
    expect(all).toHaveTextContent("recovered €350.00");
    expect(all).not.toHaveTextContent("2,600.10");
    fireEvent.click(screen.getByRole("radio", { name: "Open" }));
    const open = (await screen.findAllByText(/1 of 3 claims/))[0]!;
    expect(open).toHaveTextContent("€100.10");
    expect(open).not.toHaveTextContent("₹");
    expect(open).not.toHaveTextContent("recovered");
    expect(screen.queryByText("CLM-000001")).not.toBeInTheDocument();
  });

  it("exports the rows shown, newest first, with plain amounts and no running formula", async () => {
    await three();
    const create = vi.fn((_b: Blob) => "blob:x");
    URL.createObjectURL = create as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    showList("usr-farah");
    await screen.findByRole("link", { name: "Receipt GRN-000018" });
    await screen.findByRole("link", { name: "Parcel SHP-000001" });
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    const lines = (await create.mock.calls[0]![0].text()).split("\r\n");
    expect(lines.slice(1)).toEqual([
      "CLM-000003,'=Sea Insurer,Incoming shipment,EUR,100.1,,0,Open",
      "CLM-000002,Fast Courier,Parcel SHP-000001,INR,2100,,,Closed",
      "CLM-000001,Blue Freight,Receipt GRN-000018,EUR,400,350,,Recovered",
    ]);
  });

  it("with no claims it says so, offers no export and shows no bank note", async () => {
    showList("usr-farah");
    expect(await screen.findByText("No claims yet.")).toBeInTheDocument();
    expect(button("Download as CSV")).toBeNull();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is closed to a role without Money", async () => {
    await three();
    showList("usr-rajesh");
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByText("CLM-000001")).not.toBeInTheDocument();
  });
});
