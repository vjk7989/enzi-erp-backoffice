import { USER_ROLES, type UserRole } from "@enzi/domain";

import { PER_GROUP, searchAll, type SearchData } from "./search";

// Fixtures are made up; they follow the domain shapes (ENZ-\d{6}, +91 and ten digits).
const order = (n: number, phone?: string, extra: Record<string, unknown> = {}) => ({
  id: `o${n}`,
  number: `ENZ-${100000 + n}`,
  shipTo: { name: "Test Person", city: "Pune", ...(phone ? { phone } : {}) },
  ...extra,
});

const SELLING_GROUPS = ["Sales orders", "Customers", "Tax invoices", "Credit notes", "Customer returns", "Till receipts"];

const base = (): SearchData =>
  ({
    pos: [{ id: "p1", number: "PO-IN-100212", supplierId: "s1", purpose: "Tee", lines: [] }],
    suppliers: [{ id: "s1", name: "Test Mill", country: "India", kind: "mill" }],
    materials: [],
    requisitions: [],
    rfqs: [],
    samples: [],
    salesOrders: [order(245, "+919800010003"), order(246), order(1002, "+919811122233")],
    customers: [
      { id: "c1", phone: "+919800010003", name: "Zoë Müller", addresses: [] },
      { id: "c2", phone: "+917700011111", addresses: [] },
      { id: "c3", phone: "+919811122244", name: "Kabir Test", addresses: [] },
    ],
    invoices: [
      { id: "i1", number: "MH-W-2627-000001", date: "2026-11-02", recipient: { name: "Test Person" } },
      { id: "i2", number: "MH-BD-2627-00009", date: "2026-11-03", recipient: { name: "Test Person" } },
    ],
    creditNotes: [{ id: "n1", number: "MH-CN-2627-00001", date: "2026-11-05", recipient: { name: "Test Person" } }],
    returns: [
      { id: "ret-000001", orderNumber: "ENZ-100245", status: "requested" },
      { id: "r2", number: "RET-000002", orderNumber: "ENZ-100246", status: "received" },
    ],
    sales: [
      { id: "sale-seed-20", number: "BD-R-0007", at: "2026-11-03T10:00:00.000Z" },
      { id: "sale-seed-21", number: "BD-R-0008", at: "2026-11-04T10:00:00.000Z" },
    ],
  }) as unknown as SearchData;

const FOUNDER = { role: "founder" as UserRole, status: "active" as const };
const run = (q: string, d: SearchData = base(), user: { role: UserRole; status?: "active" | "inactive" } | null = FOUNDER) => searchAll(d, q, user);
const inGroup = (q: string, group: string, d?: SearchData) => run(q, d).filter((r) => r.group === group);

describe("empty and whitespace queries", () => {
  it.each(["", " ", "   ", "\t", "\n "])("%j returns nothing", (q) => {
    expect(run(q)).toEqual([]);
  });

  it("a query of only phone punctuation matches no phone", () => {
    for (const q of ["+91", "0", "()", "- -", "+91 ", "(+91)"]) expect(inGroup(q, "Customers"), q).toEqual([]);
  });
});

describe("a query matching across Buying and Selling", () => {
  it("shows the PO and the sales order, each under its own heading", () => {
    const r = run("1002");
    const groups = r.map((x) => x.group);
    expect(groups).toContain("Orders");
    expect(groups).toContain("Sales orders");
    expect(r.find((x) => x.group === "Orders")).toMatchObject({ id: "po-p1", label: "PO-IN-100212" });
    expect(r.find((x) => x.group === "Sales orders")).toMatchObject({ label: "ENZ-101002" });
    expect(groups.indexOf("Orders")).toBeLessThan(groups.indexOf("Sales orders"));
  });

  it("every result id is unique across all groups", () => {
    const d = base();
    const r = run("2", d);
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
  });
});

describe("Sales orders by number", () => {
  it.each(["ENZ-1002", "enz-1002", "Enz-1002"])("%j is a partial, case-insensitive match", (q) => {
    expect(inGroup(q, "Sales orders").map((r) => r.label)).toEqual(expect.arrayContaining(["ENZ-100245", "ENZ-100246"]));
  });

  it.each(["100245", "ENZ-100245", "enz-100245", "  ENZ-100245  "])("%j finds the one order", (q) => {
    expect(inGroup(q, "Sales orders").map((r) => r.id)).toEqual(["ord-o245"]);
  });

  it("a near miss finds no order", () => {
    expect(inGroup("ENZ-100299", "Sales orders")).toEqual([]);
    expect(inGroup("ENZ 100245", "Sales orders")).toEqual([]);
  });

  it("opens the order view", () => {
    expect(inGroup("ENZ-100245", "Sales orders")[0].href).toBe("/selling/orders/view?id=o245");
  });
});

describe("phone rule", () => {
  it.each(["9800010003", "98000 10003", "+91 9800010003", "+919800010003", "09800010003", "098000-10003", "(980) 001-0003", "1000"])(
    "%j finds the order and the customer with that phone",
    (q) => {
      expect(inGroup(q, "Sales orders").map((r) => r.id)).toContain("ord-o245");
      expect(inGroup(q, "Customers").map((r) => r.id)).toContain("cus-c1");
    },
  );

  it("partial digits match as a substring, not a prefix", () => {
    expect(inGroup("10003", "Customers").map((r) => r.id)).toEqual(["cus-c1"]);
    expect(inGroup("1112", "Customers").map((r) => r.id)).toEqual(["cus-c3"]);
  });

  it("the +91 country code is not part of the searchable digits", () => {
    // "9198" only exists across the +91 / number boundary.
    expect(inGroup("9198", "Customers")).toEqual([]);
  });

  it("a wrong number matches nothing", () => {
    expect(inGroup("98000 10009", "Customers")).toEqual([]);
    expect(inGroup("98000 10009", "Sales orders")).toEqual([]);
  });

  it("letters mixed with digits do not count as a phone", () => {
    expect(inGroup("98000x10003", "Customers")).toEqual([]);
  });

  it("an order without a ship-to phone is skipped by a phone query and does not throw", () => {
    const d = { ...base(), salesOrders: [order(246)] } as unknown as SearchData;
    expect(() => run("98000 10003", d)).not.toThrow();
    expect(inGroup("98000 10003", "Sales orders", d)).toEqual([]);
  });
});

describe("Customers by name", () => {
  it.each(["zoe muller", "ZOË MÜLLER", "Zoë", "müll", "zoe"])("%j finds the accented name", (q) => {
    expect(inGroup(q, "Customers")[0]).toMatchObject({ id: "cus-c1", label: "Zoë Müller", href: "/selling/customers/view?id=c1" });
  });

  it("an accented query finds a plain name", () => {
    expect(inGroup("Kábir", "Customers").map((r) => r.id)).toEqual(["cus-c3"]);
  });

  it("a customer without a name shows the phone as label and never 'undefined'", () => {
    const [c] = inGroup("77000 11111", "Customers");
    expect(c).toMatchObject({ id: "cus-c2", label: "+917700011111", sub: "+917700011111" });
    expect(inGroup("undefined", "Customers")).toEqual([]);
  });
});

describe("Tax invoices and credit notes by number", () => {
  it.each(["MH-W-2627", "mh-w-2627", "W-2627-000001", "2627-000001"])("%j finds the web invoice", (q) => {
    expect(inGroup(q, "Tax invoices")[0]).toMatchObject({ id: "tin-i1", label: "MH-W-2627-000001", href: "/selling/tax-invoices/view?id=i1" });
  });

  it("a store invoice number matches too; the hyphenless form does not", () => {
    expect(inGroup("MH-BD-2627", "Tax invoices").map((r) => r.id)).toEqual(["tin-i2"]);
    expect(inGroup("MHW2627", "Tax invoices")).toEqual([]);
  });

  it("invoices match on number only, not on the recipient name", () => {
    expect(inGroup("Test Person", "Tax invoices")).toEqual([]);
    expect(inGroup("Test Person", "Credit notes")).toEqual([]);
  });

  it("finds the credit note by number and opens the credit-note view", () => {
    expect(inGroup("MH-CN-2627-00001", "Credit notes")[0]).toMatchObject({ id: "cn-n1", label: "MH-CN-2627-00001", href: "/selling/credit-notes/view?id=n1" });
    expect(inGroup("cn-2627", "Tax invoices")).toEqual([]);
  });
});

describe("Customer returns", () => {
  it("a return without a number matches and is labelled by its id", () => {
    expect(inGroup("RET-0000", "Customer returns").map((r) => [r.label, r.sub])).toEqual(
      expect.arrayContaining([["ret-000001", "ENZ-100245 · requested"]]),
    );
  });

  it("a return with a number matches on the number and is labelled by it", () => {
    const [r] = inGroup("ret-000002", "Customer returns");
    expect(r).toMatchObject({ id: "ret-r2", label: "RET-000002", sub: "ENZ-100246 · received", href: "/selling/customer-returns/view?id=r2" });
  });

  it("a return with a number does not match on its id", () => {
    expect(inGroup("r2", "Customer returns")).toEqual([]);
  });

  it("returns do not match on their order number", () => {
    expect(inGroup("ENZ-100245", "Customer returns")).toEqual([]);
  });

  it("labels never read 'undefined'", () => {
    for (const r of run("ret")) expect(`${r.label} ${r.sub}`).not.toContain("undefined");
  });
});

describe("Till receipts", () => {
  it.each(["BD-R-0007", "bd-r-0007", "R-0007"])("%j finds the receipt and opens the sale view", (q) => {
    expect(inGroup(q, "Till receipts")).toEqual([
      { id: "sale-sale-seed-20", group: "Till receipts", label: "BD-R-0007", sub: "2026-11-03", href: "/selling/sales/view?id=sale-seed-20" },
    ]);
  });

  it("BD-R-00 finds both receipts, newest number first", () => {
    expect(inGroup("BD-R-00", "Till receipts").map((r) => r.label)).toEqual(["BD-R-0008", "BD-R-0007"]);
  });
});

describe("caps per group", () => {
  const many = (n: number): SearchData =>
    ({
      ...base(),
      pos: [],
      salesOrders: Array.from({ length: n }, (_, i) => order(500 + i, "+919800055555")),
      customers: Array.from({ length: n }, (_, i) => ({ id: `cx${i}`, phone: "+919800055555", name: `Capname ${i}`, addresses: [] })),
      invoices: Array.from({ length: n }, (_, i) => ({ id: `ix${i}`, number: `MH-W-2627-CAP${i}`, date: "2026-11-01", recipient: { name: "A" } })),
      creditNotes: Array.from({ length: n }, (_, i) => ({ id: `nx${i}`, number: `MH-CN-2627-CAP${i}`, date: "2026-11-01", recipient: { name: "A" } })),
      returns: Array.from({ length: n }, (_, i) => ({ id: `rx${i}`, number: `RET-CAP${i}`, orderNumber: "ENZ-100001", status: "requested" })),
      sales: Array.from({ length: n }, (_, i) => ({ id: `sx${i}`, number: `BD-R-CAP${i}`, at: "2026-11-01T00:00:00Z" })),
    }) as unknown as SearchData;

  const count = (d: SearchData, q: string, group: string) => run(q, d).filter((r) => r.group === group).length;
  const cases: [string, string][] = [
    ["Sales orders", "98000 55555"],
    ["Customers", "capname"],
    ["Tax invoices", "MH-W-2627-CAP"],
    ["Credit notes", "MH-CN-2627-CAP"],
    ["Customer returns", "RET-CAP"],
    ["Till receipts", "BD-R-CAP"],
  ];

  it.each(cases)("%s (%s): below, at and above the cap", (group, q) => {
    expect(count(many(PER_GROUP - 1), q, group)).toBe(PER_GROUP - 1);
    expect(count(many(PER_GROUP), q, group)).toBe(PER_GROUP);
    expect(count(many(PER_GROUP + 1), q, group)).toBe(PER_GROUP);
    expect(count(many(0), q, group)).toBe(0);
  });

  it("the cap is per group, so six full groups give six times the cap", () => {
    const d = many(PER_GROUP + 3);
    const all = [
      ...run("98000 55555", d),
      ...run("CAP", d).filter((r) => r.group !== "Customers" && r.group !== "Sales orders"),
    ];
    expect(all).toHaveLength(PER_GROUP * 2 + PER_GROUP * 4);
  });
});

describe("access", () => {
  const sellingHits = (role: UserRole, status: "active" | "inactive" = "active") =>
    searchAll(base(), "2", { role, status }).filter((r) => SELLING_GROUPS.includes(r.group));

  const SEES = ["auditor", "finance", "founder", "store", "support", "warehouse"];

  it.each([...USER_ROLES])("%s gets Selling results only if it can see selling", (role) => {
    expect(sellingHits(role).length > 0).toBe(SEES.includes(role));
  });

  it.each(["designer", "qc"] as UserRole[])("%s gets no Selling results", (role) => {
    expect(sellingHits(role)).toEqual([]);
    expect(searchAll(base(), "98000 10003", { role, status: "active" }).filter((r) => SELLING_GROUPS.includes(r.group))).toEqual([]);
  });

  it.each(["support", "store", "auditor"] as UserRole[])("%s gets every Selling group", (role) => {
    const probes: [string, string][] = [
      ["Sales orders", "ENZ-100245"],
      ["Customers", "zoe"],
      ["Tax invoices", "MH-W-2627"],
      ["Credit notes", "MH-CN"],
      ["Customer returns", "RET-000002"],
      ["Till receipts", "BD-R-0007"],
    ];
    for (const [g, q] of probes) expect(searchAll(base(), q, { role, status: "active" }).map((r) => r.group), g).toContain(g);
  });

  it("support and store see Selling without Buying results", () => {
    for (const role of ["support", "store"] as UserRole[]) {
      expect(searchAll(base(), "1002", { role, status: "active" }).map((r) => r.group)).not.toContain("Orders");
    }
  });

  it.each([...USER_ROLES])("an inactive %s gets nothing at all", (role) => {
    expect(searchAll(base(), "2", { role, status: "inactive" })).toEqual([]);
  });

  it("no user or a null user gets nothing", () => {
    expect(searchAll(base(), "ENZ", null)).toEqual([]);
    expect(searchAll(base(), "ENZ", undefined)).toEqual([]);
  });
});

describe("robustness", () => {
  it("missing Selling lists are treated as empty", () => {
    const { salesOrders, customers, invoices, creditNotes, returns, sales, ...rest } = base();
    void [salesOrders, customers, invoices, creditNotes, returns, sales];
    expect(() => run("ENZ", rest as SearchData)).not.toThrow();
    expect(run("ENZ", rest as SearchData).filter((r) => SELLING_GROUPS.includes(r.group))).toEqual([]);
  });

  it("no result for a broad query has 'undefined' in its label or sub-line", () => {
    for (const q of ["e", "2", "1", "-", "r", "0003"]) {
      for (const r of run(q)) expect(`${r.label}|${r.sub}|${r.href}`, `${q} → ${r.id}`).not.toMatch(/undefined|null/);
    }
  });

  it("never mutates the input lists or their order", () => {
    const d = base();
    // Reverse order so a sort in place would show.
    const rev = {
      ...d,
      salesOrders: [...d.salesOrders!].reverse(),
      invoices: [...d.invoices!],
      sales: [...d.sales!],
    } as SearchData;
    const before = structuredClone(rev);
    for (const q of ["ENZ", "2627", "BD-R", "ret", "98000 10003", "zoe"]) run(q, rev);
    expect(rev).toEqual(before);
  });

  it("works on frozen inputs", () => {
    const d = base();
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        Object.values(o).forEach(deepFreeze);
        Object.freeze(o);
      }
      return o;
    };
    deepFreeze(d);
    expect(() => {
      for (const q of ["ENZ", "2627", "BD-R", "ret", "98000 10003", "zoe"]) run(q, d);
    }).not.toThrow();
  });

  it("regex-like queries match literally", () => {
    for (const q of [".*", "(", "[", "\\", "+"]) expect(() => run(q)).not.toThrow();
    expect(inGroup(".*", "Sales orders")).toEqual([]);
  });
});
