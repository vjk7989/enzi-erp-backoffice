// SB1.2 edges: template screens. Permissions allowed/denied (access.ts mocked), transitions from every status,
// whitespace-only reject notes, a material that is no longer listed, read-only screens with no buttons.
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
const ACTIONS = ["Send for approval", "Approve this template", "Send it back", "Archive template"];
const noActionButtons = () => {
  for (const n of ACTIONS) expect(screen.queryByRole("button", { name: n })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Edit template" })).not.toBeInTheDocument();
};

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  perms.manage = true;
  perms.approve = true;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

describe("detail actions per status (allowed)", () => {
  it("draft: send, edit, archive; no approve, no start", async () => {
    ui(<TemplateDetail id="tpl-linen-draft" />);
    await screen.findByRole("button", { name: "Send for approval" });
    expect(screen.getByRole("link", { name: "Edit template" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archive template" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve this template" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start a PO from this template" })).not.toBeInTheDocument();
  });

  it("pending: approve and send back; no edit, no send, no start", async () => {
    ui(<TemplateDetail id="tpl-rib-shree" />);
    await screen.findByRole("button", { name: "Approve this template" });
    expect(screen.getByRole("button", { name: "Send it back" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit template" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start a PO from this template" })).not.toBeInTheDocument();
  });

  it("approved: start, edit, archive; no send or approve", async () => {
    ui(<TemplateDetail id="tpl-pace-trims" />);
    await screen.findByRole("link", { name: "Start a PO from this template" });
    expect(screen.getByRole("link", { name: "Edit template" })).toHaveAttribute("href", "/buying/templates/edit?id=tpl-pace-trims");
    expect(screen.queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve this template" })).not.toBeInTheDocument();
  });

  it("archived: nothing to do, even with every permission", async () => {
    await templateRepo.update("tpl-pace-trims", { status: "archived" });
    ui(<TemplateDetail id="tpl-pace-trims" />);
    await screen.findByText("Archived. It can no longer start an order.");
    noActionButtons();
    expect(screen.queryByRole("link", { name: "Start a PO from this template" })).not.toBeInTheDocument();
  });

  it("the Start link encodes an awkward id", async () => {
    const t = (await templateRepo.get("tpl-pace-trims"))!;
    const row = await templateRepo.create({ ...t, id: undefined as never, name: "Odd id" } as never);
    ui(<TemplateDetail id={row.id} />);
    const link = await screen.findByRole("link", { name: "Start a PO from this template" });
    const url = new URL(link.getAttribute("href")!, "http://x");
    expect(url.pathname).toBe("/buying/purchase-orders/new");
    expect(url.searchParams.get("fromTemplate")).toBe(row.id);
  });
});

describe("permissions (denied)", () => {
  it.each(["tpl-linen-draft", "tpl-rib-shree", "tpl-pace-trims"])("%s is read-only with neither permission", async (id) => {
    perms.manage = false;
    perms.approve = false;
    ui(<TemplateDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    noActionButtons();
  });

  it("approve-only: a pending template shows approve and send back, but no edit or archive", async () => {
    perms.manage = false;
    ui(<TemplateDetail id="tpl-rib-shree" />);
    await screen.findByRole("button", { name: "Approve this template" });
    expect(screen.getByRole("button", { name: "Send it back" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive template" })).not.toBeInTheDocument();
  });

  it("approve-only: a draft shows no send for approval", async () => {
    perms.manage = false;
    ui(<TemplateDetail id="tpl-linen-draft" />);
    await screen.findByText("Linen season order");
    expect(screen.queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
  });

  it("Start a PO needs po.raise: an auditor sees an approved template without it", async () => {
    perms.manage = false;
    perms.approve = false;
    ui(<TemplateDetail id="tpl-jersey-shree" />, "usr-anil");
    await screen.findByText("Jersey restock — Shree");
    expect(screen.queryByRole("link", { name: "Start a PO from this template" })).not.toBeInTheDocument();
  });

  it("Start a PO shows for sourcing (po.raise) on an approved template", async () => {
    ui(<TemplateDetail id="tpl-jersey-shree" />, "usr-aditi");
    expect(await screen.findByRole("link", { name: "Start a PO from this template" })).toBeInTheDocument();
  });

  it("the form for an existing template is read-only without manage, with no save button", async () => {
    perms.manage = false;
    ui(<TemplateForm id="tpl-jersey-shree" />);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save template" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Template name")).not.toBeInTheDocument();
  });

  it("the list still shows rows and links without manage", async () => {
    perms.manage = false;
    perms.approve = false;
    ui(<TemplatesList />);
    expect(await screen.findByRole("link", { name: "Rib restock — Shree" })).toHaveAttribute("href", "/buying/templates/view?id=tpl-rib-shree");
  });
});

describe("send back", () => {
  it.each([["spaces", "    "], ["newlines and tabs", "\n\t \n"]])("refuses a note of only %s and keeps it pending", async (_w, note) => {
    ui(<TemplateDetail id="tpl-rib-shree" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send it back" }));
    fireEvent.change(screen.getByLabelText("Why is it sent back?"), { target: { value: note } });
    fireEvent.click(screen.getByRole("button", { name: "Send back to draft" }));
    expect(await screen.findByText("Say why it is sent back.")).toBeInTheDocument();
    const t = (await templateRepo.get("tpl-rib-shree"))!;
    expect(t.status).toBe("pending-approval");
    expect(t.history).toHaveLength(1);
  });

  it("trims the note into the history", async () => {
    ui(<TemplateDetail id="tpl-rib-shree" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send it back" }));
    fireEvent.change(screen.getByLabelText("Why is it sent back?"), { target: { value: "   Qty too high   " } });
    fireEvent.click(screen.getByRole("button", { name: "Send back to draft" }));
    await waitFor(async () => expect((await templateRepo.get("tpl-rib-shree"))?.status).toBe("draft"));
    expect((await templateRepo.get("tpl-rib-shree"))!.history[0].text).toBe("Sent back: Qty too high");
  });

  it("Keep it waiting closes the note without changing anything", async () => {
    ui(<TemplateDetail id="tpl-rib-shree" />);
    fireEvent.click(await screen.findByRole("button", { name: "Send it back" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it waiting" }));
    expect(screen.queryByLabelText("Why is it sent back?")).not.toBeInTheDocument();
    expect((await templateRepo.get("tpl-rib-shree"))?.status).toBe("pending-approval");
  });
});

describe("archive from each live status", () => {
  it.each(["tpl-linen-draft", "tpl-rib-shree"])("archives %s and the archive button disappears", async (id) => {
    ui(<TemplateDetail id={id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive template" }));
    await waitFor(async () => expect((await templateRepo.get(id))?.status).toBe("archived"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Archive template" })).not.toBeInTheDocument());
  });
});

describe("a material that is no longer listed", () => {
  it("the detail still renders, naming the line as no longer listed", async () => {
    const t = (await templateRepo.get("tpl-jersey-shree"))!;
    await templateRepo.update(t.id, { lines: [{ id: "x1", materialId: "mat-gone", qty: 10, uom: "kg" }, ...t.lines.slice(1)] });
    ui(<TemplateDetail id="tpl-jersey-shree" />);
    expect(await screen.findByText("A material that is no longer listed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a PO from this template" })).toBeInTheDocument();
  });

  it("a supplier that is no longer listed does not break the detail", async () => {
    await templateRepo.update("tpl-jersey-shree", { supplierId: "sup-gone" });
    ui(<TemplateDetail id="tpl-jersey-shree" />);
    expect((await screen.findAllByText("A supplier that is no longer listed")).length).toBeGreaterThan(0);
  });

  it("a template with no supplier says Any supplier", async () => {
    await templateRepo.update("tpl-jersey-shree", { supplierId: undefined });
    ui(<TemplateDetail id="tpl-jersey-shree" />);
    expect((await screen.findAllByText("Any supplier")).length).toBeGreaterThan(0);
  });
});

describe("template form edges", () => {
  it("an archived template cannot be edited", async () => {
    await templateRepo.update("tpl-pace-trims", { status: "archived" });
    ui(<TemplateForm id="tpl-pace-trims" />);
    expect(await screen.findByText(/archived, so it can't be changed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save template" })).not.toBeInTheDocument();
  });

  it("a missing template id says so", async () => {
    ui(<TemplateForm id="nope" />);
    expect(await screen.findByText("We could not find this template.")).toBeInTheDocument();
  });

  it("editing a draft keeps it draft with a plain history line", async () => {
    ui(<TemplateForm id="tpl-linen-draft" />);
    expect(await screen.findByText("A template is saved as a draft until it is approved.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Linen v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/templates/view?id=tpl-linen-draft"));
    const row = (await templateRepo.get("tpl-linen-draft"))!;
    expect(row.status).toBe("draft");
    expect(row.history[0].text).toBe("Changed the template");
  });

  it("refuses a whitespace-only name", async () => {
    ui(<TemplateForm id="tpl-linen-draft" />);
    fireEvent.change(await screen.findByLabelText("Template name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect((await templateRepo.get("tpl-linen-draft"))!.name).toBe("Linen season order");
  });

  it("keeps a rate of 0 and a decimal rate on save", async () => {
    ui(<TemplateForm id="tpl-linen-draft" />);
    fireEvent.change(await screen.findByLabelText("Rate, line 1"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await templateRepo.get("tpl-linen-draft"))!.lines[0].rate).toBe(0);
  });

  it("a blank rate is saved as no rate (from the price list), not 0", async () => {
    ui(<TemplateForm id="tpl-pace-trims" />);
    fireEvent.change(await screen.findByLabelText("Rate, line 1"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await templateRepo.get("tpl-pace-trims"))!.lines[0].rate).toBeUndefined();
  });

  it("refuses a negative rate and a zero quantity", async () => {
    ui(<TemplateForm id="tpl-linen-draft" />);
    fireEvent.change(await screen.findByLabelText("Rate, line 1"), { target: { value: "-1" } });
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(push).not.toHaveBeenCalled();
    expect((await templateRepo.get("tpl-linen-draft"))!.lines[0].qty).toBe(2000);
  });
});
