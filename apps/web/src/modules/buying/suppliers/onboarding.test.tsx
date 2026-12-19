// E10.2: MSME fields, onboarding card, approve, seed v2.
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";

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

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
const pick = async (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const base = (country: string) => {
  fill("Supplier name", "Test Mill");
  fill("Country", country);
  fill("Payment terms", "Net 30");
};
const row = (over: object) => ({
  name: "Test Mill", kind: "mill" as const, country: "India", currency: "INR", paymentTerms: "Net 30", rating: 3,
  contacts: [{ name: "A", phone: "123" }], status: "active" as const, onboarding: "pending" as const, ...over,
});

describe("form", () => {
  it("shows the MSME fields for India only", async () => {
    ui(<SupplierForm />);
    await screen.findByLabelText("Country");
    expect(screen.queryByLabelText("MSME status")).not.toBeInTheDocument();
    fill("Country", "India");
    expect(screen.getByLabelText("MSME status")).toBeInTheDocument();
    expect(screen.queryByLabelText("Udyam number")).not.toBeInTheDocument();
    await pick("MSME status", "Micro");
    expect(screen.getByLabelText("Udyam number")).toBeInTheDocument();
  });

  it("refuses micro without Udyam, and a bad shape", async () => {
    ui(<SupplierForm />);
    await screen.findByLabelText("Country");
    base("India");
    await pick("MSME status", "Micro");
    save();
    expect(await screen.findByText("Enter the Udyam registration number.")).toBeInTheDocument();
    fill("Udyam number", "UDYAM-MH-19-12345");
    save();
    expect(await screen.findByText("Enter a Udyam number like UDYAM-MH-19-0012345.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect((await supplierRepo.list({ pageSize: 10_000 })).items).toHaveLength(15);
  });

  it("saves a new supplier as pending, Udyam upper-cased, with the plain toast", async () => {
    ui(<SupplierForm />);
    await screen.findByLabelText("Country");
    base("India");
    await pick("MSME status", "Micro");
    fill("Udyam number", " udyam-mh-19-0012345 ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("Test Mill is added to your suppliers.");
    const made = (await supplierRepo.list({ pageSize: 10_000 })).items.find((s) => s.name === "Test Mill")!;
    expect(made).toMatchObject({ onboarding: "pending", msme: "micro", udyam: "UDYAM-MH-19-0012345" });
  });

  it("Not an MSME and foreign suppliers save udyam undefined", async () => {
    ui(<SupplierForm />);
    await screen.findByLabelText("Country");
    base("India");
    await pick("MSME status", "Not an MSME");
    expect(screen.queryByLabelText("Udyam number")).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await supplierRepo.list({ pageSize: 10_000 })).items.find((s) => s.name === "Test Mill")!;
    expect(made.msme).toBe("no");
    expect(made.udyam).toBeUndefined();
  });

  it("editing an approved supplier keeps it approved", async () => {
    ui(<SupplierForm id="sup-shree" />);
    await screen.findByDisplayValue("Shree Textiles Surat");
    fill("Payment terms", "Net 60 days");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const s = (await supplierRepo.get("sup-shree"))!;
    expect(s.onboarding).toBeUndefined();
    expect(s).toMatchObject({ msme: "medium", udyam: "UDYAM-GJ-22-0001234" });
  });
});

describe("detail", () => {
  it("shows the pill, the checklist and the MSME fact", async () => {
    await supplierRepo.createWithId("sup-new", row({ gstin: "24AAAPS1234C1ZK", msme: "micro", udyam: "UDYAM-MH-19-0012345" }));
    ui(<SupplierDetail id="sup-new" />);
    expect(await screen.findAllByText("Awaiting approval")).not.toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Onboarding" })).toBeInTheDocument();
    expect(screen.getAllByText("Missing").length).toBeGreaterThan(0);
    expect(screen.getByText("Micro · UDYAM-MH-19-0012345")).toBeInTheDocument();
  });

  it("the founder is refused with gaps and nothing changes", async () => {
    await supplierRepo.createWithId("sup-new", row({}));
    ui(<SupplierDetail id="sup-new" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve supplier" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Finish the checklist first. Add their GSTIN.");
    expect((await supplierRepo.get("sup-new"))!.onboarding).toBe("pending");
  });

  it("the founder approves a complete supplier and the audit line is written", async () => {
    await supplierRepo.createWithId(
      "sup-new",
      row({
        country: "Peru", contacts: [{ name: "A", email: "a@example.com" }],
        bank: { accountName: "X", accountNo: "1234", swift: "ABCDPEPL", verifiedBy: "usr-farah" },
      }),
    );
    ui(<SupplierDetail id="sup-new" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve supplier" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Test Mill is approved. Orders can be raised now."));
    expect((await supplierRepo.get("sup-new"))!.onboarding).toBeUndefined();
    const logs = (await activityRepo.list({ filters: { recordType: "supplier", recordId: "sup-new" }, pageSize: 100 })).items;
    expect(logs.map((l) => l.text)).toContain("Approved the supplier");
  });

  it("a sourcing user sees no Approve button", async () => {
    await supplierRepo.createWithId("sup-new", row({}));
    ui(<SupplierDetail id="sup-new" />, "usr-aditi");
    expect(await screen.findByText("Only the founder approves new suppliers.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve supplier" })).not.toBeInTheDocument();
  });

  it("an approved supplier has no Onboarding card", async () => {
    ui(<SupplierDetail id="sup-metro" />);
    expect(await screen.findByText("Micro · UDYAM-MH-19-0012345")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Onboarding" })).not.toBeInTheDocument();
  });
});

describe("seed (demo)", () => {
  it("the 5 Indian rows carry demo MSME values, none is pending, 15 rows", async () => {
    const items = (await supplierRepo.list({ pageSize: 10_000 })).items;
    expect(items).toHaveLength(15);
    expect(items.filter((s) => s.onboarding)).toHaveLength(0);
    const m = Object.fromEntries(items.filter((s) => s.msme).map((s) => [s.id, `${s.msme} ${s.udyam}`]));
    expect(m).toEqual({
      "sup-shree": "medium UDYAM-GJ-22-0001234",
      "sup-kavya": "micro UDYAM-TN-27-0004567",
      "sup-metro": "micro UDYAM-MH-19-0012345",
      "sup-threadline": "micro UDYAM-TN-27-0006123",
      "sup-packcraft": "small UDYAM-MH-17-0098765",
    });
    await supplierRepo.createWithId("sup-x", row({}));
    expect(localStorage.getItem("enzi:v2:suppliers")).not.toBeNull();
  });
});
