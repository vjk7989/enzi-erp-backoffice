// SB1.2 edges: the PO template and price list seeds hang together (ids unique, references resolve, no overlaps).
import { describe, expect, it } from "vitest";
import { agreedRate, findOverlap, PriceListSchema, type PriceListEntry } from "@enzi/domain/procurement/price-list";
import { PoTemplateSchema, type PoTemplate } from "@enzi/domain/procurement/po-template";
import templatesSeed from "@/src/data/seed/buying/po-templates.json";
import pricesSeed from "@/src/data/seed/buying/price-lists.json";
import companies from "@/src/data/seed/companies.json";
import materials from "@/src/data/seed/materials.json";
import suppliers from "@/src/data/seed/suppliers.json";

const stamp = { createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
const templates = (templatesSeed as unknown as Omit<PoTemplate, "createdAt" | "updatedAt">[]).map((t) => ({ ...t, ...stamp }) as PoTemplate);
const prices = (pricesSeed as unknown as Omit<PriceListEntry, "createdAt" | "updatedAt">[]).map((p) => ({ ...p, ...stamp }) as PriceListEntry);
const supplierById = new Map(suppliers.map((s) => [s.id, s]));
const materialById = new Map(materials.map((m) => [m.id, m]));
const companyIds = new Set(companies.map((c) => c.id));
const SEED_TODAY = "2026-12-10";

const dupes = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);

describe("PO template seed", () => {
  it("every row passes the schema", () => {
    for (const t of templates) expect(PoTemplateSchema.safeParse(t).success, t.id).toBe(true);
  });
  it("template ids and line ids are unique", () => {
    expect(dupes(templates.map((t) => t.id))).toEqual([]);
    expect(dupes(templates.flatMap((t) => t.lines.map((l) => l.id)))).toEqual([]);
  });
  it("suppliers, companies and materials resolve", () => {
    for (const t of templates) {
      if (t.supplierId) expect(supplierById.has(t.supplierId), `${t.id} supplier`).toBe(true);
      expect(companyIds.has(t.companyId), `${t.id} company`).toBe(true);
      for (const l of t.lines) expect(materialById.has(l.materialId), `${t.id} ${l.materialId}`).toBe(true);
    }
  });
  it("each line is in its material's unit", () => {
    for (const t of templates) for (const l of t.lines) expect(l.uom, `${t.id} ${l.id}`).toBe(materialById.get(l.materialId)!.uom);
  });
  it("a template with a supplier is in that supplier's currency", () => {
    for (const t of templates) if (t.supplierId) expect(t.currency, t.id).toBe(supplierById.get(t.supplierId)!.currency);
  });
  it("history is newest first and the latest entry matches the status", () => {
    const lastText: Record<string, RegExp> = { approved: /^Approved$/, "pending-approval": /^Sent for approval$/, draft: /^(Created|Changed|Sent back)/, archived: /^Archived$/ };
    for (const t of templates) {
      const at = t.history.map((h) => h.at);
      expect([...at].sort().reverse(), t.id).toEqual(at);
      expect(t.history[0]?.text, t.id).toMatch(lastText[t.status]);
    }
  });
  it("there is at least one template in each of draft, pending and approved", () => {
    for (const s of ["draft", "pending-approval", "approved"]) expect(templates.some((t) => t.status === s), s).toBe(true);
  });
  it("an approved template line with no rate has an agreed rate on the seed date, in the template's currency", () => {
    for (const t of templates.filter((x) => x.status === "approved" && x.supplierId))
      for (const l of t.lines.filter((x) => x.rate === undefined)) {
        const a = agreedRate(prices, t.supplierId!, l.materialId, SEED_TODAY, l.qty);
        expect(a, `${t.id} ${l.materialId}`).not.toBeNull();
        expect(a!.currency, `${t.id} ${l.materialId}`).toBe(t.currency);
      }
  });
});

describe("price list seed", () => {
  it("every row passes the schema", () => {
    for (const p of prices) expect(PriceListSchema.safeParse(p).success, p.id).toBe(true);
  });
  it("ids are unique", () => {
    expect(dupes(prices.map((p) => p.id))).toEqual([]);
  });
  it("suppliers and materials resolve, and each rate is in its supplier's currency", () => {
    for (const p of prices) {
      expect(supplierById.has(p.supplierId), `${p.id} supplier`).toBe(true);
      expect(materialById.has(p.materialId), `${p.id} material`).toBe(true);
      expect(p.currency, p.id).toBe(supplierById.get(p.supplierId)!.currency);
    }
  });
  it("no two seeded rates overlap for the same supplier, material and tier", () => {
    for (const p of prices) expect(findOverlap(prices, p)?.id, p.id).toBeUndefined();
  });
  it("the seed has the jersey tier at 1000 and an ended 2025 rate to show", () => {
    expect(agreedRate(prices, "sup-shree", "mat-jer-ember", SEED_TODAY, 1000)?.rate).toBe(298);
    expect(agreedRate(prices, "sup-shree", "mat-jer-ember", SEED_TODAY, 999)?.rate).toBe(312);
    expect(agreedRate(prices, "sup-shree", "mat-jer-ember", "2025-12-31")?.rate).toBe(295);
  });
});
