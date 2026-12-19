// S6.1 edges: Money record links (plan S6.1 AC 3).
import { editHref, recordHref, type RecordKind } from "./links";
import { areaForPath } from "./nav";

const MONEY: RecordKind[] = ["journals", "payment-runs", "landed-costs"];
const OTHERS: [RecordKind, string][] = [
  ["styles", "/stock"],
  ["orders", "/selling"],
  ["tax-invoices", "/selling"],
  ["credit-notes", "/selling"],
  ["arrivals", "/warehouse"],
  ["tech-packs", "/making"],
  ["inspections", "/making"],
  ["purchase-orders", "/buying"],
  ["templates", "/buying"],
];

const awkward = [
  ["a space", "JV 0001"],
  ["a slash", "JV/2627/0001"],
  ["a question mark", "what?x"],
  ["an ampersand and equals", "a&b=c"],
  ["a hash", "pr#7"],
  ["a percent sign", "100%"],
  ["an already-encoded looking id", "a%20b"],
  ["a plus sign", "a+b"],
  ["unicode and a rupee sign", "भुगतान-००१ ₹"],
  ["a backslash (Windows-style)", "C:\\money\\jv\\001"],
  ["leading and trailing spaces", "  JV-1  "],
  ["dots that look like a parent path", "../../buying"],
];

const idOf = (href: string) => new URL(href, "http://x").searchParams.get("id");
const pathOf = (href: string) => new URL(href, "http://x").pathname;
const onlyOneId = (href: string) => {
  expect(href.indexOf("#")).toBe(-1);
  expect(href.split("?")).toHaveLength(2);
  expect(href.slice(href.indexOf("?") + 1).split("&")).toHaveLength(1);
};

describe("Money record kinds live under /money (AC 3)", () => {
  it.each(MONEY)("%s view and edit go to /money/<kind>/view|edit", (kind) => {
    expect(recordHref(kind, "x1")).toBe(`/money/${kind}/view?id=x1`);
    expect(editHref(kind, "x1")).toBe(`/money/${kind}/edit?id=x1`);
  });

  it.each(MONEY)("%s links land in the Money area", (kind) => {
    expect(areaForPath(recordHref(kind, "a/b#c"))).toEqual({ area: "money", label: "Money" });
    expect(areaForPath(editHref(kind, "a?b"))?.area).toBe("money");
  });

  it.each(MONEY.flatMap((k) => awkward.map(([what, id]) => [k, what, id] as const)))("%s round-trips an id with %s", (kind, _what, id) => {
    for (const href of [recordHref(kind, id), editHref(kind, id)]) {
      expect(idOf(href)).toBe(id);
      expect(pathOf(href)).toBe(`/money/${kind}/${href.includes("/edit?") ? "edit" : "view"}`);
      onlyOneId(href);
    }
  });

  it.each(MONEY)("%s keeps an empty id as an empty id=", (kind) => {
    expect(recordHref(kind, "")).toBe(`/money/${kind}/view?id=`);
    expect(idOf(editHref(kind, ""))).toBe("");
  });

  it("encodes exactly once (no double decode of a percent)", () => {
    expect(recordHref("journals", "%41")).toBe("/money/journals/view?id=%2541");
    expect(recordHref("payment-runs", "PR/1 2")).toBe("/money/payment-runs/view?id=PR%2F1%202");
  });
});

describe("existing kinds are unchanged (AC 3)", () => {
  it.each(OTHERS)("%s stays under %s", (kind, base) => {
    expect(recordHref(kind, "x")).toBe(`${base}/${kind}/view?id=x`);
    expect(editHref(kind, "x")).toBe(`${base}/${kind}/edit?id=x`);
  });

  it("no non-Money kind lands in /money", () => {
    for (const [kind] of OTHERS) expect(pathOf(recordHref(kind, "x")).startsWith("/money/"), kind).toBe(false);
  });
});

describe("an unknown kind (outside the type) keeps the old /buying fallback", () => {
  // E9.5 made "periods" a real Money kind (/money/periods/view, checklist-page.edge.test.tsx); its singular stays unknown.
  it.each(["journal", "Journals", "payment-run", "landed-cost", "period", "money", "payables", ""])("%j falls back to /buying, never /money", (kind) => {
    const href = recordHref(kind as RecordKind, "x");
    expect(href).toBe(`/buying/${kind}/view?id=x`);
    expect(pathOf(href).startsWith("/money")).toBe(false);
  });
});
