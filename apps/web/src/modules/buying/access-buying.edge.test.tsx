// S1.20.4a edge: on the PO, receipt, invoice and return screens every control follows the access matrix (ADR-030), role
// by role, and follows a session that changes while the screen is open.
import { notifySessionChange, SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";
import { can, ROLES } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceDetail } from "./invoices/invoice-detail";
import { InvoiceForm } from "./invoices/invoice-form";
import { InvoiceList } from "./invoices/invoice-list";
import { PurchaseOrderDetail } from "./purchase-orders/po-detail";
import { PurchaseOrderForm } from "./purchase-orders/po-form";
import { PO_212, renderAs } from "./purchase-orders/test-utils";
import { ReceiptDetail } from "./receipts/receipt-detail";
import { ReceiptForm } from "./receipts/receipt-form";
import { ReceiptList } from "./receipts/receipt-list";
import { ReturnDetail } from "./returns/return-detail";
import { ReturnForm } from "./returns/return-form";
import { ReturnList } from "./returns/return-list";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  search = "";
});

const SENTENCE = "You can view this but not change it.";
const USER: Record<UserRole, string> = {
  founder: "usr-sujith",
  sourcing: "usr-aditi",
  designer: "usr-kabir",
  qc: "usr-meera",
  finance: "usr-farah",
  warehouse: "usr-rajesh",
  store: "usr-priya",
  support: "usr-neha",
  hr: "usr-devika",
  auditor: "usr-anil",
};
const ROLE_IDS = ROLES.map((r) => r.id);
const allowed = (role: UserRole, key: string) => can({ role }, key);
const control = (name: string | RegExp) => screen.queryByRole("link", { name }) ?? screen.queryByRole("button", { name });

const switchTo = (id: string) =>
  act(() => {
    localStorage.setItem(SESSION_KEY, id);
    notifySessionChange();
  });

/* ---------- purchase order detail ---------- */

describe("PO-IN-000212 short card, role by role", () => {
  it.each(ROLE_IDS)("%s: 'Ask for a credit note' follows return.raise, 'Record a delivery' follows receipt.post", async (role) => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, USER[role]);
    await screen.findByText("120 m did not arrive");
    expect(!!screen.queryByRole("link", { name: "Ask for a credit note" }), "credit note").toBe(allowed(role, "return.raise"));
    expect(screen.queryAllByRole("link", { name: "Record a delivery" }).length > 0, "record a delivery").toBe(allowed(role, "receipt.post"));
    expect(!!control("Accept the short delivery"), "accept short").toBe(allowed(role, "po.transition"));
    expect(!!control("Cancel the remainder"), "cancel remainder").toBe(allowed(role, "po.transition"));
    expect(!!control("Change this order"), "change").toBe(allowed(role, "po.raise"));
  });

  it("the credit-note link carries the order and the short kind", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, USER.warehouse);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toHaveAttribute("href", `/buying/returns/new?po=${PO_212}&kind=short`);
  });
});

describe("a shipped order: 'Record a delivery' follows receipt.post", () => {
  it.each(ROLE_IDS)("%s on PO-IN-000213", async (role) => {
    renderAs(<PurchaseOrderDetail id="po-in-000213" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    await screen.findAllByText("PO-IN-000213");
    expect(screen.queryAllByRole("link", { name: "Record a delivery" }).length > 0).toBe(allowed(role, "receipt.post"));
  });
});

/* ---------- receipts ---------- */

describe("receipts, role by role", () => {
  it.each(ROLE_IDS)("%s: list 'Record a delivery' follows receipt.post", async (role) => {
    renderAs(<ReceiptList />, USER[role]);
    await screen.findByText("GRN-000001");
    expect(!!control(/Record a delivery/)).toBe(allowed(role, "receipt.post"));
  });

  it.each(ROLE_IDS)("%s: 'Send goods back' on a posted receipt follows return.raise", async (role) => {
    renderAs(<ReceiptDetail id="rcp-000001" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    expect(!!screen.queryByRole("link", { name: "Send goods back" })).toBe(allowed(role, "return.raise"));
  });

  it.each(ROLE_IDS)("%s: post and delete on a draft receipt follow receipt.post", async (role) => {
    renderAs(<ReceiptDetail id="rcp-000016" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    expect(!!control("Post this receipt")).toBe(allowed(role, "receipt.post"));
    expect(!!control("Delete draft")).toBe(allowed(role, "receipt.post"));
    expect(control("Send goods back")).toBeNull();
  });

  it.each(ROLE_IDS)("%s: receipt form on ?po= shows the sentence exactly when receipt.post is missing", async (role) => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, USER[role]);
    if (allowed(role, "receipt.post")) {
      expect(await screen.findByLabelText("Quantity received, line 1")).toBeInTheDocument();
      expect(screen.queryByText(SENTENCE)).toBeNull();
    } else {
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
      expect(screen.queryByLabelText("Quantity received, line 1")).toBeNull();
    }
  });
});

/* ---------- invoices ---------- */

describe("invoices, role by role", () => {
  it.each(ROLE_IDS)("%s: list 'Record an invoice' follows invoice.match", async (role) => {
    renderAs(<InvoiceList />, USER[role]);
    await screen.findByText("ST-2291");
    expect(!!control(/Record an invoice/)).toBe(allowed(role, "invoice.match"));
  });

  it.each(ROLE_IDS)("%s: a matched invoice's decisions follow invoice.decide", async (role) => {
    renderAs(<InvoiceDetail id="inv-000006" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    expect(!!control("Approve for payment")).toBe(allowed(role, "invoice.decide"));
    expect(!!control("Hold the payment")).toBe(allowed(role, "invoice.decide"));
  });

  it.each(ROLE_IDS)("%s: a difference invoice's credit-note link follows return.raise, accept follows invoice.decide", async (role) => {
    renderAs(<InvoiceDetail id="inv-000001" />, USER[role]);
    await screen.findByText(/billed that we cannot match/);
    expect(!!screen.queryByRole("link", { name: "Ask for a credit note" }), "credit note").toBe(allowed(role, "return.raise"));
    expect(!!control("Approve and accept the difference"), "accept").toBe(allowed(role, "invoice.decide"));
  });

  it.each(ROLE_IDS)("%s: invoice form on ?po= shows the sentence exactly when invoice.match is missing", async (role) => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, USER[role]);
    if (allowed(role, "invoice.match")) {
      expect(await screen.findByLabelText("Number on their invoice")).toBeInTheDocument();
      expect(screen.queryByText(SENTENCE)).toBeNull();
    } else {
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
      expect(screen.queryByLabelText("Number on their invoice")).toBeNull();
    }
  });
});

/* ---------- returns ---------- */

describe("returns, role by role", () => {
  it.each(ROLE_IDS)("%s: list 'New return or note' follows return.raise", async (role) => {
    renderAs(<ReturnList />, USER[role]);
    await screen.findByText("DN-000001");
    expect(!!control("New return or note")).toBe(allowed(role, "return.raise"));
  });

  it.each(ROLE_IDS)("%s: acknowledge (raised) and settle (acknowledged) both follow return.settle", async (role) => {
    const { unmount } = renderAs(<ReturnDetail id="ret-dn-1" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    expect(!!control("Supplier acknowledged it"), "acknowledge").toBe(allowed(role, "return.settle"));
    unmount();
    renderAs(<ReturnDetail id="ret-cnr-1" />, USER[role]);
    await screen.findByRole("heading", { level: 1 });
    expect(!!control("Mark as settled"), "settle").toBe(allowed(role, "return.settle"));
  });

  it.each(ROLE_IDS)("%s: return form on ?po= shows the sentence exactly when return.raise is missing", async (role) => {
    search = `po=${PO_212}&kind=short`;
    renderAs(<ReturnForm />, USER[role]);
    if (allowed(role, "return.raise")) {
      expect((await screen.findAllByLabelText(/^Quantity for /)).length).toBeGreaterThan(0);
      expect(screen.queryByText(SENTENCE)).toBeNull();
    } else {
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
      expect(screen.queryByLabelText(/^Quantity for /)).toBeNull();
    }
  });

  it("a settled note offers neither action, even to the founder", async () => {
    renderAs(<ReturnDetail id="ret-cnr-2" />, USER.founder);
    await screen.findByRole("heading", { level: 1 });
    expect(control("Supplier acknowledged it")).toBeNull();
    expect(control("Mark as settled")).toBeNull();
  });
});

/* ---------- purchase order form and price ---------- */

describe("purchase order form: /new and /edit follow po.raise, price follows status + matrix", () => {
  it.each(ROLE_IDS)("%s: /new and /edit show the sentence exactly when po.raise is missing", async (role) => {
    const { unmount } = renderAs(<PurchaseOrderForm />, USER[role]);
    if (allowed(role, "po.raise")) {
      await waitFor(() => expect(screen.queryByText(SENTENCE)).toBeNull());
    } else {
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    }
    unmount();
    renderAs(<PurchaseOrderForm id="po-in-000219" />, USER[role]);
    if (allowed(role, "po.raise")) {
      expect(await screen.findByLabelText("Rate, line 1")).toBeInTheDocument();
    } else {
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
      expect(screen.queryByLabelText("Rate, line 1")).toBeNull();
    }
  });

  it("draft + sourcing: the rate is editable", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />, USER.sourcing);
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
  });

  it("sent + sourcing: the rate is locked", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, USER.sourcing);
    expect(await screen.findByLabelText("Rate, line 1")).toBeDisabled();
  });

  it("sent + founder: the rate is editable", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, USER.founder);
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
  });

  it("auditor: no rate field on a draft or a sent order", async () => {
    for (const id of ["po-in-000219", "po-in-000218"]) {
      const { unmount } = renderAs(<PurchaseOrderForm id={id} />, USER.auditor);
      expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
      expect(screen.queryByLabelText("Rate, line 1")).toBeNull();
      unmount();
    }
  });
});

/* ---------- the session changes while the screen is open ---------- */

describe("a role switched mid-session takes the actions away on the next render", () => {
  it("founder → auditor on PO-IN-000212: credit note, delivery and change links disappear", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, USER.founder);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
    switchTo(USER.auditor);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Ask for a credit note" })).toBeNull());
    expect(screen.queryAllByRole("link", { name: "Record a delivery" })).toHaveLength(0);
    expect(control("Change this order")).toBeNull();
    expect(control("Accept the short delivery")).toBeNull();
  });

  it("sourcing → warehouse on a raised note: acknowledge disappears", async () => {
    renderAs(<ReturnDetail id="ret-dn-1" />, USER.sourcing);
    expect(await screen.findByRole("button", { name: "Supplier acknowledged it" })).toBeInTheDocument();
    switchTo(USER.warehouse);
    await waitFor(() => expect(control("Supplier acknowledged it")).toBeNull());
  });

  it("founder → designer on the receipt form: the form gives way to the sentence", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, USER.founder);
    await screen.findByLabelText("Quantity received, line 1");
    switchTo(USER.designer);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity received, line 1")).toBeNull();
  });

  it("the founder's role changed to sourcing in settings: a sent order's rate locks", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, USER.founder);
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
    act(() => saveUsers(readUsers().map((u) => (u.id === USER.founder ? { ...u, role: "sourcing" } : u))));
    await waitFor(() => expect(screen.getByLabelText("Rate, line 1")).toBeDisabled());
  });

  it("the founder switched off mid-session: the session is no longer the founder, so a sent order's rate locks", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, USER.founder);
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
    act(() => saveUsers(readUsers().map((u) => (u.id === USER.founder ? { ...u, status: "inactive" } : u))));
    await waitFor(() => expect(screen.queryByLabelText("Rate, line 1")).not.toBeEnabled());
  });
});
