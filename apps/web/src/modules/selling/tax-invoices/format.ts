const inr2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Exact rupees, always two decimals. */
export const money2 = (n: number) => `₹${inr2.format(n)}`;
