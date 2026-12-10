import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { templateRepo } from "./data";
import { TemplateDetail } from "./template-detail";
import { TemplateForm } from "./template-form";
import { TemplatesList } from "./templates-list";

const perms = vi.hoisted(() => ({ manage: true, approve: true }));
vi.mock("./access", () => ({
  canManageTemplates: () => perms.manage,
  canApproveTemplates: () => perms.approve,
  canManagePriceLists: () => true,
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams("") }));

const ui = (node: React.ReactNode, user = "usr-sujith") => {
  localStorage.setItem(SESSION_KEY, user);
  return render(<AppProviders>{node}</AppProviders>);
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  perms.manage = true;
  perms.approve = true;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

describe("Templates list", () => {
  it("lists every template and filters by status chip", async () => {
    ui(<TemplatesList />);
    expect(await screen.findByRole("link", { name: "Jersey restock — Shree" })).toBeInTheDocument();
    expect(screen.getByText("5 of 5 templates")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Awaiting approval" }));
    expect(await screen.findByText("1 of 5 templates")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rib restock — Shree" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Approved" }));
    expect(await screen.findByText("3 of 5 templates")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Archived" }));
    expect(await screen.findByText("No template in this group.")).toBeInTheDocument();
  });

  it("searches by name", async () => {
    ui(<TemplatesList />);
    await screen.findByRole("link", { name: "Jersey restock — Shree" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "linen" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Jersey restock — Shree" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Linen season order" })).toBeInTheDocument();
  });

  it("hides New template without the permission", async () => {
    perms.manage = false;
    ui(<TemplatesList />);
    await screen.findByRole("link", { name: "Jersey restock — Shree" });
    expect(screen.queryByRole("link", { name: "New template" })).not.toBeInTheDocument();
  });
});

describe("Template detail", () => {
  it("offers 'Start a PO' only on an approved template, pointing at fromTemplate", async () => {
    ui(<TemplateDetail id="tpl-jersey-shree" />);
    const link = await screen.findByRole("link", { name: "Start a PO from this template" });
    expect(link).toHaveAttribute("href", "/buying/purchase-orders/new?fromTemplate=tpl-jersey-shree");
  });

  it("does not offer it on a draft or a pending template", async () => {
    ui(<TemplateDetail id="tpl-linen-draft" />);
    await screen.findByRole("button", { name: "Send for approval" });
    expect(screen.queryByRole("link", { name: "Start a PO from this template" })).not.toBeInTheDocument();
  });

  it("submit then approve walks the template to approved and logs both", async () => {
    ui(<TemplateDetail id="tpl-linen-draft" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send for approval" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve this template" }));
    await waitFor(async () => expect((await templateRepo.get("tpl-linen-draft"))?.status).toBe("approved"));
    const h = (await templateRepo.get("tpl-linen-draft"))!.history.map((x) => x.text);
    expect(h.slice(0, 2)).toEqual(["Approved", "Sent for approval"]);
  });

  it("send back needs a note and returns the template to draft", async () => {
    ui(<TemplateDetail id="tpl-rib-shree" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send it back" }));
    fireEvent.click(screen.getByRole("button", { name: "Send back to draft" }));
    expect(await screen.findByText("Say why it is sent back.")).toBeInTheDocument();
    expect((await templateRepo.get("tpl-rib-shree"))?.status).toBe("pending-approval");
    fireEvent.change(screen.getByLabelText("Why is it sent back?"), { target: { value: "Quantity too high" } });
    fireEvent.click(screen.getByRole("button", { name: "Send back to draft" }));
    await waitFor(async () => expect((await templateRepo.get("tpl-rib-shree"))?.status).toBe("draft"));
    expect((await templateRepo.get("tpl-rib-shree"))?.history[0].text).toBe("Sent back: Quantity too high");
  });

  it("without approve permission a pending template has no Approve button", async () => {
    perms.approve = false;
    ui(<TemplateDetail id="tpl-rib-shree" />);
    await screen.findByText("Waiting for the founder to approve it.");
    expect(screen.queryByRole("button", { name: "Approve this template" })).not.toBeInTheDocument();
  });

  it("is read-only without manage: no edit, send or archive", async () => {
    perms.manage = false;
    perms.approve = false;
    ui(<TemplateDetail id="tpl-linen-draft" />);
    await screen.findByText("Linen season order");
    for (const n of ["Send for approval", "Edit template", "Archive template"]) expect(screen.queryByRole(n === "Edit template" ? "link" : "button", { name: n })).not.toBeInTheDocument();
  });

  it("archives with a confirmation", async () => {
    ui(<TemplateDetail id="tpl-jersey-shree" />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive template" }));
    await waitFor(async () => expect((await templateRepo.get("tpl-jersey-shree"))?.status).toBe("archived"));
  });

  it("says when the template is missing", async () => {
    ui(<TemplateDetail id="nope" />);
    expect(await screen.findByText("We could not find this template.")).toBeInTheDocument();
  });
});

describe("Template form", () => {
  it("shows a read-only notice without the permission", async () => {
    perms.manage = false;
    ui(<TemplateForm />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save template" })).not.toBeInTheDocument();
  });

  it("asks for a name and a line before saving", async () => {
    ui(<TemplateForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save template" }));
    expect(await screen.findAllByText("Fill this in.")).not.toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("creates a draft with a history entry", async () => {
    ui(<TemplateForm />);
    fireEvent.change(await screen.findByLabelText("Template name"), { target: { value: "Rib monthly" } });
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Material, line 1" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /FAB-RIB-EMB/ }));
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = (await templateRepo.list({ pageSize: 100 })).items.find((t) => t.name === "Rib monthly")!;
    expect(row.status).toBe("draft");
    expect(row.supplierId).toBeUndefined();
    expect(row.lines[0]).toMatchObject({ materialId: "mat-rib-ember", qty: 50, uom: "kg" });
    expect(row.history[0].text).toBe("Created the template");
  });

  it("editing an approved template sends it back to draft", async () => {
    ui(<TemplateForm id="tpl-jersey-shree" />);
    expect(await screen.findByText("Saving a change sends it back for approval.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Jersey restock v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = (await templateRepo.get("tpl-jersey-shree"))!;
    expect(row).toMatchObject({ name: "Jersey restock v2", status: "draft" });
    expect(row.history[0].text).toMatch(/approval again/);
  });

  it("a pending template cannot be edited", async () => {
    ui(<TemplateForm id="tpl-rib-shree" />);
    expect(await screen.findByText(/waiting for approval, so it can't be changed/)).toBeInTheDocument();
  });
});
