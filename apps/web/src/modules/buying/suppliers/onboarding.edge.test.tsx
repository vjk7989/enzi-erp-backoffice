// E10.2 edges: Udyam casing and shape, MSME switches (Micro -> no, India -> abroad), pending on create
// and kept on edit, pill precedence, approve refusals and success, roles without the button,
// the foreign checklist, the MSME fact and the v2 seed.
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";
import { SuppliersList } from "./suppliers-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const ui = (node: ReactNode, userId = "usr-sujith") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<AppProviders>{node}</AppProviders>);
};
beforeEach(() => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

const BAD = "Enter a Udyam number like UDYAM-MH-19-0012345.";
const NOT_FOUNDER = "Only the founder approves new suppliers.";
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const newForm = async (country = "India") => {
  ui(<SupplierForm />);
  await screen.findByLabelText("Country");
  fill("Supplier name", "Edge Mill");
  fill("Country", country);
  fill("Payment terms", "Net 30");
};
const saved = async () => {
  await waitFor(() => expect(push).toHaveBeenCalled());
  return (await supplierRepo.list({ pageSize: 10_000 })).items.find((s) => s.name === "Edge Mill")!;
};
const row = (over: object = {}) => ({
  name: "Edge Mill", kind: "mill" as const, country: "India", currency: "INR", paymentTerms: "Net 30", rating: 3,
  contacts: [{ name: "A", phone: "123" }], status: "active" as const, onboarding: "pending" as const, ...over,
});
const logsOf = async (id: string) =>
  (await activityRepo.list({ filters: { recordType: "supplier", recordId: id }, pageSize: 100 })).items.map((l) => l.text);

describe("Udyam and MSME in the form (R5, §4.1)", () => {
  it("lower case with spaces around it is saved upper-cased and trimmed", async () => {
    await newForm(" india ");
    await pick("MSME status", "Small");
    fill("Udyam number", "  udyam-gj-22-0001234\t");
    save();
    expect(await saved()).toMatchObject({ msme: "small", udyam: "UDYAM-GJ-22-0001234", onboarding: "pending" });
  });

  it("a bad shape (letter-digit state code) gives the R5 sentence and saves nothing", async () => {
    await newForm();
    await pick("MSME status", "Medium");
    fill("Udyam number", "UDYAM-M1-19-0012345");
    save();
    expect(await screen.findByText(BAD)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await supplierRepo.list({ pageSize: 10_000 })).items).toHaveLength(15);
  });

  it("switching from Micro (with a Udyam typed) to Not an MSME saves udyam undefined", async () => {
    await newForm();
    await pick("MSME status", "Micro");
    fill("Udyam number", "UDYAM-MH-19-0012345");
    await pick("MSME status", "Not an MSME");
    expect(screen.queryByLabelText("Udyam number")).not.toBeInTheDocument();
    save();
    const s = await saved();
    expect(s.msme).toBe("no");
    expect(s.udyam).toBeUndefined();
  });

  it("switching country away from India hides both fields and saves both undefined", async () => {
    await newForm();
    await pick("MSME status", "Micro");
    fill("Udyam number", "UDYAM-MH-19-0012345");
    fill("Country", "Peru");
    expect(screen.queryByLabelText("MSME status")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Udyam number")).not.toBeInTheDocument();
    save();
    const s = await saved();
    expect(s.msme).toBeUndefined();
    expect(s.udyam).toBeUndefined();
  });
});

describe("pending marker (R1, §4.3)", () => {
  it("a new supplier is pending and the list pill reads Awaiting approval", async () => {
    await newForm();
    await pick("MSME status", "Not an MSME");
    save();
    expect((await saved()).onboarding).toBe("pending");
    expect(toast).toHaveBeenCalledWith("Edge Mill is added to your suppliers.");
    ui(<SuppliersList />);
    const tr = (await screen.findByRole("link", { name: "Edge Mill" })).closest("tr")!;
    expect(within(tr).getByText("Awaiting approval")).toBeInTheDocument();
    const shree = screen.getByRole("link", { name: "Shree Textiles Surat" }).closest("tr")!;
    expect(within(shree).getByText("Active")).toBeInTheDocument();
  });

  it("on hold wins over awaiting approval in the list pill", async () => {
    await supplierRepo.createWithId("sup-edge", row({ status: "on-hold", holdReason: "Quality" }));
    ui(<SuppliersList />);
    const tr = (await screen.findByRole("link", { name: "Edge Mill" })).closest("tr")!;
    expect(within(tr).getByText("On hold")).toBeInTheDocument();
    expect(within(tr).queryByText("Awaiting approval")).not.toBeInTheDocument();
  });

  it("editing an approved supplier keeps it approved (no marker added)", async () => {
    ui(<SupplierForm id="sup-kavya" />);
    await screen.findByLabelText("Udyam number");
    fill("Payment terms", "Net 15");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const s = (await supplierRepo.get("sup-kavya"))!;
    expect(s.paymentTerms).toBe("Net 15");
    expect(s.onboarding).toBeUndefined();
    expect(s).toMatchObject({ msme: "micro", udyam: "UDYAM-TN-27-0004567" });
  });

  it("editing a pending supplier keeps it pending", async () => {
    await supplierRepo.createWithId("sup-edge", row({ msme: "no" }));
    ui(<SupplierForm id="sup-edge" />);
    await screen.findByDisplayValue("Edge Mill");
    fill("Payment terms", "Net 45");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await supplierRepo.get("sup-edge")).toMatchObject({ paymentTerms: "Net 45", onboarding: "pending" });
  });
});

describe("approve (R3, §4.2)", () => {
  // Indian mill, all of R2 except "Bank verified by a second person": the founder entered the bank.
  const almost = row({
    gstin: "27AAAFM9012E1ZB", pan: "AAAFM9012E", msme: "micro", udyam: "UDYAM-MH-19-0012345",
    bank: { accountName: "Edge Mill", accountNo: "1234567890", ifsc: "HDFC0001234", changedBy: "usr-sujith" },
  });

  it("the founder with a gap is refused with the first gap and nothing changes", async () => {
    await supplierRepo.createWithId("sup-edge", almost);
    ui(<SupplierDetail id="sup-edge" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve supplier" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Finish the checklist first. Have a second person verify their bank details.");
    expect((await supplierRepo.get("sup-edge"))!.onboarding).toBe("pending");
    expect(await logsOf("sup-edge")).not.toContain("Approved the supplier");
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Onboarding" })).toBeInTheDocument();
  });

  it("after finance verifies the bank, the founder approves: toast, audit line, card gone, no second approve", async () => {
    await supplierRepo.createWithId("sup-edge", almost);
    const finance = ui(<SupplierDetail id="sup-edge" />, "usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Verify bank details" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The bank details are verified."));
    finance.unmount();
    toast.mockClear();

    ui(<SupplierDetail id="sup-edge" />);
    expect(await screen.findByRole("heading", { name: "Onboarding" })).toBeInTheDocument();
    expect(screen.queryByText("Missing")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve supplier" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Edge Mill is approved. Orders can be raised now."));
    expect((await supplierRepo.get("sup-edge"))!.onboarding).toBeUndefined();
    expect(await logsOf("sup-edge")).toContain("Approved the supplier");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Onboarding" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Approve supplier" })).not.toBeInTheDocument();
    expect(screen.queryByText("Awaiting approval")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a fast double click approves once: one toast, one audit line", async () => {
    await supplierRepo.createWithId("sup-edge", row({ country: "Peru", bank: { accountName: "X", accountNo: "1234", swift: "ABCDPEPL", verifiedBy: "usr-farah" } }));
    ui(<SupplierDetail id="sup-edge" />);
    const button = await screen.findByRole("button", { name: "Approve supplier" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Onboarding" })).not.toBeInTheDocument());
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect((await logsOf("sup-edge")).filter((t) => t === "Approved the supplier")).toHaveLength(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sourcing", "usr-aditi"],
    ["finance", "usr-farah"],
  ])("a %s user sees the founder sentence and no button", async (_role, userId) => {
    await supplierRepo.createWithId("sup-edge", almost);
    ui(<SupplierDetail id="sup-edge" />, userId);
    expect(await screen.findByText(NOT_FOUNDER)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Onboarding" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve supplier" })).not.toBeInTheDocument();
  });

  it("a foreign pending supplier's checklist has only the 3 bank and contact items", async () => {
    await supplierRepo.createWithId("sup-edge", row({ country: "Peru", currency: "USD" }));
    ui(<SupplierDetail id="sup-edge" />);
    await screen.findByRole("heading", { name: "Onboarding" });
    const list = screen.getByText("Bank verified by a second person").closest("ul")!;
    const items = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Bank detailsMissing", "Bank verified by a second personMissing", "ContactDone"]);
    expect(screen.queryByText("MSME")).not.toBeInTheDocument();
  });
});

describe("MSME fact (§4.2)", () => {
  it.each([
    [{ msme: "micro", udyam: "UDYAM-MH-19-0012345" }, "Micro · UDYAM-MH-19-0012345"],
    [{ msme: "no" }, "Not an MSME"],
    [{}, "Not recorded"],
  ])("%o shows %s", async (over, text) => {
    await supplierRepo.createWithId("sup-edge", row({ ...over, onboarding: undefined }));
    ui(<SupplierDetail id="sup-edge" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe("seed v2 (demo, §3.3)", () => {
  it("15 rows, none pending, the 5 Indian rows carry demo MSME values, stored under v2 only", async () => {
    const items = (await supplierRepo.list({ pageSize: 10_000 })).items;
    expect(items).toHaveLength(15);
    expect(items.some((s) => s.onboarding !== undefined)).toBe(false);
    const msme = items.filter((s) => s.msme).map((s) => [s.id, s.msme, s.udyam]);
    expect(msme).toEqual(
      expect.arrayContaining([
        ["sup-shree", "medium", "UDYAM-GJ-22-0001234"],
        ["sup-kavya", "micro", "UDYAM-TN-27-0004567"],
        ["sup-metro", "micro", "UDYAM-MH-19-0012345"],
        ["sup-packcraft", "small", "UDYAM-MH-17-0098765"],
        ["sup-threadline", "micro", "UDYAM-TN-27-0006123"],
      ]),
    );
    expect(msme).toHaveLength(5);
    await supplierRepo.update("sup-shree", { rating: 4 });
    expect(localStorage.getItem("enzi:v2:suppliers")).not.toBeNull();
    expect(localStorage.getItem("enzi:v1:suppliers")).toBeNull();
  });

  it("a visitor's v1 store is ignored and the v2 seed is used (§3.4)", async () => {
    localStorage.setItem("enzi:v1:suppliers", JSON.stringify([{ id: "sup-old", name: "Old Only" }]));
    const items = (await supplierRepo.list({ pageSize: 10_000 })).items;
    expect(items.find((s) => s.id === "sup-old")).toBeUndefined();
    expect(items.find((s) => s.id === "sup-metro")?.msme).toBe("micro");
  });
});
