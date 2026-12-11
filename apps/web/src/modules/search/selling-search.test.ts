import { describe, expect, it } from "vitest";

import { PER_GROUP, searchAll, type SearchData } from "./search";

const order = (n: number, phone?: string) => ({ id: `o${n}`, number: `ENZ-${100000 + n}`, shipTo: { name: "Asha Rao", city: "Pune", phone } });
const d = {
  pos: [{ id: "p1", number: "PO-IN-000212", supplierId: "s1", purpose: "Tee", lines: [] }],
  suppliers: [{ id: "s1", name: "Shree", country: "India", kind: "mill" }],
  materials: [],
  requisitions: [],
  rfqs: [],
  samples: [],
  salesOrders: [order(245, "+919820012345"), order(246)],
  customers: [
    { id: "c1", phone: "+919820012345", name: "Zoë Müller", addresses: [] },
    { id: "c2", phone: "+917700011111", addresses: [] },
  ],
  invoices: [{ id: "i1", number: "MH-W-2627-000001", date: "2026-11-02", recipient: { name: "Asha Rao" } }],
  creditNotes: [{ id: "n1", number: "MH-CN-2627-00001", date: "2026-11-05", recipient: { name: "Asha Rao" } }],
  returns: [{ id: "ret-000001", orderNumber: "ENZ-100245", status: "requested" }],
  sales: [{ id: "s9", number: "BD-R-0007", at: "2026-11-03T10:00:00Z" }],
} as unknown as SearchData;

const run = (q: string, role: "founder" | "support" | "store" | "auditor" | "designer" | "qc" = "founder") => searchAll(d, q, { role });
const ids = (q: string, role?: Parameters<typeof run>[1]) => run(q, role).map((r) => r.id);

describe("Selling search", () => {
  it("finds an order by number, any case, partial, and opens it", () => {
    expect(run("enz-100245")[0]).toMatchObject({ group: "Sales orders", label: "ENZ-100245", href: "/selling/orders/view?id=o245" });
    expect(ids("100246")).toEqual(["ord-o246"]);
    expect(ids("ENZ-9")).toEqual([]);
  });

  it("finds orders and customers by phone in any format", () => {
    for (const q of ["9820012345", "+91 98200-12345", "098200 12345", "98200"]) {
      expect(ids(q)).toEqual(["ord-o245", "cus-c1"]);
    }
    expect(ids("+91 77000 11111")).toEqual(["cus-c2"]);
    expect(ids("9999999999")).toEqual([]);
  });

  it("finds a customer by name with accents folded", () => {
    expect(run("zoe muller")[0]).toMatchObject({ group: "Customers", label: "Zoë Müller", href: "/selling/customers/view?id=c1" });
    expect(ids("nobody")).toEqual([]);
  });

  it("finds invoices, credit notes, returns and till receipts by number", () => {
    expect(run("2627-000001")[0]).toMatchObject({ group: "Tax invoices", href: "/selling/tax-invoices/view?id=i1" });
    expect(run("cn-2627")[0]).toMatchObject({ group: "Credit notes", href: "/selling/credit-notes/view?id=n1" });
    expect(run("RET-0000")[0]).toMatchObject({ group: "Customer returns", href: "/selling/customer-returns/view?id=ret-000001" });
    expect(run("bd-r-00")[0]).toMatchObject({ group: "Till receipts", href: "/selling/sales/view?id=s9" });
    for (const q of ["MH-X", "CN-9", "RET-9", "BD-R-9"]) expect(ids(q)).toEqual([]);
  });

  it("matches a return on its number when it has one, else its id", () => {
    const x = { ...d, returns: [{ id: "r1", number: "RET-000001", orderNumber: "ENZ-1", status: "requested" }, { id: "ret-old", orderNumber: "ENZ-2", status: "requested" }] } as unknown as SearchData;
    expect(searchAll(x, "ret-0000", { role: "founder" }).map((r) => r.label)).toEqual(["RET-000001"]);
    expect(searchAll(x, "r1", { role: "founder" }).filter((r) => r.group === "Customer returns")).toEqual([]);
    expect(searchAll(x, "RET-OLD", { role: "founder" }).map((r) => r.label)).toEqual(["ret-old"]);
  });

  it("gates on the selling area", () => {
    for (const role of ["designer", "qc"] as const) expect(ids("ENZ", role)).toEqual([]);
    for (const role of ["support", "store", "auditor"] as const) expect(ids("ENZ", role)).toContain("ord-o245");
  });

  it("puts Selling groups after Buying, in a fixed order", () => {
    const x = {
      ...d,
      pos: [{ id: "p1", number: "ENZ-PO", supplierId: "s1", purpose: "", lines: [] }],
      sales: [{ id: "s9", number: "ENZ-S", at: "2026-11-03" }],
      invoices: [{ id: "i1", number: "ENZ-I", date: "d", recipient: { name: "A" } }],
      creditNotes: [{ id: "n1", number: "ENZ-C", date: "d", recipient: { name: "A" } }],
      returns: [{ id: "enz-r", orderNumber: "x", status: "requested" }],
      customers: [{ id: "c1", phone: "+919820012345", name: "Enzo", addresses: [] }],
    } as unknown as SearchData;
    const groups = searchAll(x, "enz", { role: "founder" }).map((r) => r.group);
    expect(groups.filter((g, i) => g !== groups[i - 1])).toEqual(["Orders", "Sales orders", "Customers", "Tax invoices", "Credit notes", "Customer returns", "Till receipts"]);
    expect(searchAll(x, "enz", { role: "founder" })[0].id).toBe("po-p1");
  });

  it("caps each group", () => {
    const many = { ...d, salesOrders: Array.from({ length: 9 }, (_, i) => order(i)) } as unknown as SearchData;
    expect(searchAll(many, "ENZ", { role: "store" })).toHaveLength(PER_GROUP);
  });
});
