import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { can, ROLES } from "../access";
import { canEditPrice, canRaise, canTransition } from "./purchase-order";
import { canPostReceipt } from "./receipt";
import { canRaiseReturn, canSettleReturn } from "./return-note";
import { canDecideInvoice, canMatchInvoice } from "./supplier-invoice";

const draft = { status: "draft" as const, lines: [{}] as never };
const sent = { status: "sent" as const, lines: [] };

describe("buying role helpers follow the access matrix, role by role", () => {
  for (const { id: role } of ROLES) {
    it(role, () => {
      const u = { role };
      expect(canRaise(u)).toBe(can(u, "po.raise"));
      expect(canTransition(draft, "sent", u)).toBe(can(u, "po.transition"));
      expect(canEditPrice(draft, u)).toBe(can(u, "po.raise"));
      expect(canEditPrice(sent, u)).toBe(can(u, "po.changePrice"));
      expect(canPostReceipt(u)).toBe(can(u, "receipt.post"));
      expect(canMatchInvoice(u)).toBe(can(u, "invoice.match"));
      expect(canDecideInvoice(u)).toBe(can(u, "invoice.decide"));
      expect(canRaiseReturn(u)).toBe(can(u, "return.raise"));
      expect(canSettleReturn(u)).toBe(can(u, "return.settle"));
    });
  }

  it("an auditor, and nobody at all, can do none of it", () => {
    for (const u of [{ role: "auditor" as const }, null, undefined]) {
      expect([canRaise(u), canTransition(draft, "sent", u), canEditPrice(draft, u), canEditPrice(sent, u), canPostReceipt(u), canMatchInvoice(u), canDecideInvoice(u), canRaiseReturn(u), canSettleReturn(u)]).toEqual(Array(9).fill(false));
    }
  });

  it("a legal move is still refused for a role without po.transition, and an illegal one for a role with it", () => {
    expect(canTransition(draft, "sent", { role: "finance" })).toBe(false);
    expect(canTransition(draft, "closed", { role: "founder" })).toBe(false);
  });

  it("the four files name no role: membership comes only from the matrix", () => {
    for (const f of ["purchase-order", "receipt", "supplier-invoice", "return-note"]) {
      const src = readFileSync(new URL(`./${f}.ts`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/role\s*(===|!==|==)\s*["']/);
      expect(src, f).not.toMatch(/(RAISERS|SETTLERS|PAYERS|MATCHERS|BUYER_ROLES)/);
    }
  });
});
