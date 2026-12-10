import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { ContractDetail } from "./contracts/contract-detail";
import { ContractForm } from "./contracts/contract-form";
import { ContractsList } from "./contracts/contracts-list";
import { MaterialForm } from "./materials/material-form";
import { MaterialsList } from "./materials/materials-list";
import { ReportsPage } from "./reports/reports-page";
import { SupplierDetail } from "./suppliers/supplier-detail";
import { SupplierForm } from "./suppliers/supplier-form";
import { SuppliersList } from "./suppliers/suppliers-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const as = (userId: string, ui: ReactElement) => {
  resetAll();
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};

const READ_ONLY = "You can view this but not change it.";
const READERS = [
  ["usr-anil", "auditor"],
  ["usr-kabir", "designer"],
  ["usr-meera", "qc"],
  ["usr-farah", "finance"],
  ["usr-rajesh", "warehouse"],
] as const;
const WRITERS = [
  ["usr-aditi", "sourcing"],
  ["usr-sujith", "founder"],
] as const;

describe.each(READERS)("%s (%s) reads the masters but cannot change them", (id) => {
  it("suppliers: no New button, no actions on a supplier, form shows the notice", async () => {
    const { unmount } = as(id, <SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    expect(screen.queryByRole("link", { name: "New supplier" })).not.toBeInTheDocument();
    unmount();
    const detail = as(id, <SupplierDetail id="sup-kavya" />);
    await screen.findByRole("heading", { level: 1, name: /Kavya/ });
    for (const name of ["Edit supplier", "Put on hold", "Release from hold", "Delete supplier"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
    detail.unmount();
    as(id, <SupplierForm id="sup-kavya" />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save supplier" })).not.toBeInTheDocument();
  });

  it("suppliers: the new-supplier URL shows the notice and no form", async () => {
    as(id, <SupplierForm />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByLabelText("Supplier name")).not.toBeInTheDocument();
  });

  it("materials: names are plain text, no New button, form shows the notice", async () => {
    const { unmount } = as(id, <MaterialsList />);
    await screen.findAllByText(/Single jersey 180 gsm/);
    expect(screen.queryByRole("link", { name: "New material" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Single jersey 180 gsm/ })).not.toBeInTheDocument();
    unmount();
    as(id, <MaterialForm id="mat-jer-ember" />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save material" })).not.toBeInTheDocument();
  });

  it("contracts: no New button, no renew, edit or delete, form shows the notice", async () => {
    const { unmount } = as(id, <ContractsList />);
    await screen.findByRole("link", { name: "Jersey and rib rate agreement" });
    expect(screen.queryByRole("link", { name: "New contract" })).not.toBeInTheDocument();
    unmount();
    const detail = as(id, <ContractDetail id="ct-shree-jersey" />);
    await screen.findByRole("heading", { level: 1, name: "Jersey and rib rate agreement" });
    for (const name of ["Renew for the next period", "Edit contract", "Delete contract"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
    detail.unmount();
    as(id, <ContractForm id="ct-shree-jersey" />);
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
  });
});

describe.each(WRITERS)("%s (%s) can change the masters", (id) => {
  it("sees the New buttons and the supplier actions", async () => {
    const a = as(id, <SuppliersList />);
    expect(await screen.findByRole("link", { name: "New supplier" })).toBeInTheDocument();
    a.unmount();
    const b = as(id, <MaterialsList />);
    expect(await screen.findByRole("link", { name: "New material" })).toBeInTheDocument();
    b.unmount();
    const c = as(id, <ContractsList />);
    expect(await screen.findByRole("link", { name: "New contract" })).toBeInTheDocument();
    c.unmount();
    as(id, <SupplierDetail id="sup-kavya" />);
    expect(await screen.findByRole("link", { name: "Edit supplier" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Put on hold" })).toBeInTheDocument();
  });
});

describe("Reports access", () => {
  it.each([
    ["usr-anil", "auditor"],
    ["usr-aditi", "sourcing"],
    ["usr-farah", "finance"],
    ["usr-sujith", "founder"],
  ])("%s (%s) can read reports and download CSV", async (id) => {
    as(id, <ReportsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Download as CSV" })).toBeInTheDocument();
  });

  it.each([
    ["usr-kabir", "designer"],
    ["usr-meera", "qc"],
    ["usr-rajesh", "warehouse"],
  ])("%s (%s) sees no access page, no report and no CSV", async (id) => {
    as(id, <ReportsPage />);
    expect(await screen.findByText("You don't have access to Reports.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today");
    expect(screen.queryByRole("button", { name: "Download as CSV" })).not.toBeInTheDocument();
  });
});
