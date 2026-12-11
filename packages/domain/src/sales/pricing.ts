import type { Style } from "../product/style";

/** The price a customer pays (tax-inclusive): the member price for a member when the style has one, else the MRP. */
export function priceFor(style: Pick<Style, "mrp" | "memberPrice">, opts: { member: boolean }): number {
  return opts.member && style.memberPrice !== undefined ? style.memberPrice : style.mrp;
}
