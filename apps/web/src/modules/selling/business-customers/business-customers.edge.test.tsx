// E25.1 edges on the screens: rights, double clicks, two saves at once, switched-off customers. docs/bmad/epics/e25-e26-b2b.md.
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ALL, businessRepo, useSaveBusiness } from "./data";
import { BusinessCustomerDetail } from "./detail";
import { BusinessCustomerForm } from "./form";
import { BusinessCustomerList } from "./list";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const SUPPORT = "usr-neha";
const FINANCE = "usr-farah";
const FOUNDER = "usr-sujith";
const as = (id: string) => localStorage.setItem(SESSION_KEY, id);
const show = (ui: React.ReactElement) => render(ui, { wrapper: AppProviders });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const saveButton = () => screen.getByRole("button", { name: "Save customer" });
const all = async () => (await businessRepo.list(ALL)).items;

const fillNew = async (gstin: string) => {
  await screen.findByLabelText("Business name");
  type("Business name", "New Trader");
  type("Mobile number", "098000 20001"); // the mobile of Sample Traders: sharing is allowed
  type("GSTIN", gstin);
  for (const p of ["Billing", "Delivery"]) {
    type(`${p} street and area`, "5 Demo Lane");
    type(`${p} city`, "Pune");
    type(`${p} PIN code`, "411001");
    await choose(`${p} state`, "Maharashtra");
  }
};

// Radix Select scrolls the chosen option into view; jsdom has no layout.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  localStorage.clear();
  router.push.mockClear();
});

describe("adding", () => {
  it("customer service saves one customer on a double click: GSTIN in capitals, 0 days, limit 0", async () => {
    as(SUPPORT);
    show(<BusinessCustomerForm />);
    await fillNew(" 27aapfu0939f1zv ");
    fireEvent.click(saveButton());
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const rows = await all();
    expect(rows).toHaveLength(4);
    const row = rows.find((r) => r.name === "New Trader")!;
    expect(row).toMatchObject({ gstin: "27AAPFU0939F1ZV", phone: "+919800020001", termsDays: 0, creditLimit: 0, active: true });
    expect(row.history).toMatchObject([{ by: "Neha Kulkarni" }]);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it("a GSTIN already used is refused with the name, and nothing is stored", async () => {
    as(SUPPORT);
    show(<BusinessCustomerForm />);
    await fillNew("27AABCS1234F1ZR");
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Sample Traders already uses this GSTIN.");
    expect(await all()).toHaveLength(3);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("two saves at once with the same new GSTIN store it once", async () => {
    const { result } = renderHook(() => useSaveBusiness(), { wrapper: AppProviders });
    await waitFor(() => expect(result.current).toBeTruthy());
    const place = { line: "5 Demo Lane", city: "Pune", stateCode: "MH" as const, pin: "411001" };
    const add = (name: string) => result.current(undefined, () => ({ name, phone: "+919800020008", gstin: "27AAPFU0939F1ZV", billing: place, delivery: place, termsDays: 0, creditLimit: 0, active: true }), { id: SUPPORT, name: "Neha Kulkarni", role: "support" });
    const [first, second] = await Promise.all([add("First"), add("Second")]);
    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, error: "First already uses this GSTIN." });
    expect((await all()).filter((r) => r.gstin === "27AAPFU0939F1ZV").map((r) => r.name)).toEqual(["First"]);
  });

  it("finance cannot add", async () => {
    as(FINANCE);
    show(<BusinessCustomerForm />);
    expect(await screen.findByText(/Customer service, store managers and the founder keep this list/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save customer" })).toBeNull();
  });
});

describe("editing", () => {
  it("finance types only days and limit; a limit with commas is read and the history has from and to", async () => {
    as(FINANCE);
    show(<BusinessCustomerForm id="bc-003" />);
    await screen.findByLabelText("Business name");
    for (const label of ["Business name", "Mobile number", "Contact person", "Email", "GSTIN", "Billing city", "Delivery PIN code"]) expect(screen.getByLabelText(label), label).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Delivery state" })).toBeDisabled();
    type("Days to pay", "45");
    type("Credit limit (₹)", "2,50,000");
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const row = (await businessRepo.get("bc-003"))!;
    expect(row).toMatchObject({ name: "Example Outfitters", termsDays: 45, creditLimit: 250000 });
    expect(row.history.map((h) => h.text)).toEqual(["Payment terms changed from 0 to 45 days.", "Credit limit changed from ₹0 to ₹2,50,000."]);
  });

  it.each([["Days to pay", ""], ["Days to pay", "181"], ["Credit limit (₹)", ""], ["Credit limit (₹)", "-1"]])("%s as %j is refused and the terms stay", async (label, value) => {
    as(FOUNDER);
    show(<BusinessCustomerForm id="bc-001" />);
    await screen.findByLabelText(label);
    type(label, value);
    fireEvent.click(saveButton());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await businessRepo.get("bc-001")).toMatchObject({ termsDays: 30, creditLimit: 100000, history: [] });
  });

  it("emptying the GSTIN and the contact removes them", async () => {
    as(SUPPORT);
    show(<BusinessCustomerForm id="bc-001" />);
    await screen.findByLabelText("GSTIN");
    type("GSTIN", " ");
    type("Contact person", "");
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const row = (await businessRepo.get("bc-001"))!;
    expect([row.gstin, row.contact]).toEqual([undefined, undefined]);
    expect(row).toMatchObject({ termsDays: 30, creditLimit: 100000 });
  });

  it("customer service with an old form open never puts back the terms finance changed meanwhile", async () => {
    as(SUPPORT);
    show(<BusinessCustomerForm id="bc-001" />);
    await screen.findByLabelText("Contact person");
    await businessRepo.update("bc-001", { termsDays: 7, creditLimit: 20000 }); // another tab
    type("Contact person", "Someone Else");
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.push.mock.calls.length + screen.queryAllByRole("alert").length).toBeGreaterThan(0));
    expect(await businessRepo.get("bc-001")).toMatchObject({ termsDays: 7, creditLimit: 20000 });
  });

  it("saving an old form does not switch a customer on again that was switched off meanwhile (AC 4)", async () => {
    as(SUPPORT);
    show(<BusinessCustomerForm id="bc-001" />);
    await screen.findByLabelText("Contact person");
    await businessRepo.update("bc-001", { active: false }); // another tab
    type("Contact person", "Someone Else");
    fireEvent.click(saveButton());
    await waitFor(() => expect(router.push.mock.calls.length + screen.queryAllByRole("alert").length).toBeGreaterThan(0));
    expect((await businessRepo.get("bc-001"))?.active).toBe(false);
  });
});

describe("detail and list (AC 4, rights)", () => {
  it("shows Edit and Switch off by right, and Delete to nobody", async () => {
    const cases: [string, boolean, boolean][] = [[FOUNDER, true, true], [SUPPORT, true, true], ["usr-priya", true, true], [FINANCE, true, false], ["usr-anil", false, false]];
    for (const [id, edit, off] of cases) {
      as(id);
      show(<BusinessCustomerDetail id="bc-001" />);
      await screen.findByRole("heading", { name: "Sample Traders" });
      expect(!!screen.queryByRole("link", { name: "Edit" }), `${id} edit`).toBe(edit);
      expect(!!screen.queryByRole("button", { name: "Switch off" }), `${id} switch off`).toBe(off);
      expect(screen.queryByRole("button", { name: /delete|remove/i }), `${id} delete`).toBeNull();
      cleanup();
    }
  });

  it("a double click on Switch off writes one line", async () => {
    as(SUPPORT);
    show(<BusinessCustomerDetail id="bc-001" />);
    const button = await screen.findByRole("button", { name: "Switch off" });
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole("button", { name: "Use again" });
    const row = (await businessRepo.get("bc-001"))!;
    expect(row.active).toBe(false);
    expect(row.history).toHaveLength(1);
  });

  it("a switched-off customer leaves the first list, is under Not in use, and search works there", async () => {
    await businessRepo.update("bc-002", { active: false });
    as(SUPPORT);
    show(<BusinessCustomerList />);
    await screen.findByRole("link", { name: "Sample Traders" });
    expect(screen.queryByRole("link", { name: "Demo Retail Bengaluru" })).toBeNull();
    fireEvent.click(screen.getByText("Not in use"));
    expect(await screen.findByRole("link", { name: "Demo Retail Bengaluru" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sample Traders" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no such trader" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Demo Retail Bengaluru" })).toBeNull());
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "29AABCD5678" } });
    expect(await screen.findByRole("link", { name: "Demo Retail Bengaluru" })).toBeInTheDocument();
  });

  it("only those who keep customers see New business customer", async () => {
    for (const [id, shown] of [[SUPPORT, true], [FINANCE, false], ["usr-anil", false]] as const) {
      as(id);
      show(<BusinessCustomerList />);
      await screen.findByRole("link", { name: "Sample Traders" });
      expect(!!screen.queryByRole("link", { name: "New business customer" }), id).toBe(shown);
      cleanup();
    }
  });
});
