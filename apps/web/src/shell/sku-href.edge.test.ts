// S2.2.1 edges: skuHref(id, {place, state}) round-trips awkward values through the query string.
import { STOCK_STATES } from "@enzi/domain/stock/ledger";
import { skuHref } from "./links";

const parse = (href: string) => {
  const u = new URL(href, "http://x");
  return { path: u.pathname, id: u.searchParams.get("id"), place: u.searchParams.get("place"), state: u.searchParams.get("state"), keys: [...u.searchParams.keys()] };
};

const awkward = [
  ["a space", "loc a"],
  ["a slash", "loc/22/91"],
  ["a question mark", "what?x"],
  ["an ampersand and equals", "a&b=c"],
  ["a hash", "loc#7"],
  ["a percent sign", "100%"],
  ["an already-encoded looking value", "a%20b"],
  ["a plus sign", "a+b"],
  ["unicode", "बिल-००१ ✓ café"],
  ["a backslash (Windows-style)", "C:\\loc\\001"],
  ["leading and trailing spaces", "  loc-1  "],
];

describe("skuHref", () => {
  it("bare id: only ?id=, on /stock/sku/view", () => {
    expect(parse(skuHref("sku-a"))).toEqual({ path: "/stock/sku/view", id: "sku-a", place: null, state: null, keys: ["id"] });
  });

  it("an empty filter object, or empty strings, add nothing", () => {
    expect(skuHref("sku-a", {})).toBe("/stock/sku/view?id=sku-a");
    expect(skuHref("sku-a", { place: "", state: "" })).toBe("/stock/sku/view?id=sku-a");
    expect(skuHref("sku-a", { place: undefined, state: undefined })).toBe("/stock/sku/view?id=sku-a");
  });

  it("place only, state only, and the order id, place, state", () => {
    expect(parse(skuHref("sku-a", { place: "loc-x" })).keys).toEqual(["id", "place"]);
    expect(parse(skuHref("sku-a", { state: "held" })).keys).toEqual(["id", "state"]);
    expect(parse(skuHref("sku-a", { state: "held", place: "loc-x" })).keys).toEqual(["id", "place", "state"]);
  });

  it.each(STOCK_STATES)("state %s round-trips unchanged", (state) => {
    expect(parse(skuHref("sku-a", { place: "loc-x", state })).state).toBe(state);
  });

  it.each(awkward)("an id with %s round-trips", (_, v) => {
    const p = parse(skuHref(v));
    expect(p.id).toBe(v);
    expect(p.path).toBe("/stock/sku/view");
    expect(p.keys).toEqual(["id"]);
  });

  it.each(awkward)("a place and state with %s round-trip and cannot inject extra params", (_, v) => {
    const p = parse(skuHref("sku-a", { place: v, state: v }));
    expect(p).toMatchObject({ id: "sku-a", place: v, state: v, keys: ["id", "place", "state"] });
  });

  it("an empty id still gives id= (the record route then says no record was chosen)", () => {
    expect(parse(skuHref(""))).toMatchObject({ id: "", keys: ["id"] });
  });

  it("whitespace-only place or state IS kept (only empty strings are dropped) — records the code", () => {
    expect(parse(skuHref("sku-a", { place: " ", state: " " }))).toMatchObject({ place: " ", state: " " });
  });
});
