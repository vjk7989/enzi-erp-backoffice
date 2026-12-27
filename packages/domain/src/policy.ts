type Def = { label: string; hint: string; unit: "%" | "days" | "₹" | "pieces" | "attempts" | "points" | "times" | "members"; default: number; min: number; max: number; decimals?: number };

/** Every business limit the founder can change. Add a row only when a screen or rule reads it. */
export const POLICIES = {
  "invoice.tolerancePct": { label: "Invoice difference allowed (%)", hint: "How far a supplier's invoice may differ from the order.", unit: "%", default: 0.5, min: 0, max: 10, decimals: 2 },
  "invoice.toleranceInr": { label: "Invoice difference allowed on rupee orders (₹)", hint: "The rupee amount a rupee order's invoice may differ by.", unit: "₹", default: 500, min: 0, max: 100000 },
  "buying.overIssuePct": { label: "Extra material a factory may get (%)", hint: "Material issued above what the work order needs.", unit: "%", default: 5, min: 0, max: 50 },
  "buying.contractExpiringDays": { label: "Warn before a contract ends (days)", hint: "When a contract starts to show as ending soon.", unit: "days", default: 60, min: 1, max: 365 },
  "buying.claimWithinDays": { label: "Claim on a delivery within (days)", hint: "Time to raise a claim after goods arrive.", unit: "days", default: 3, min: 1, max: 90 },
  "stock.countDecideDays": { label: "Decide on a stock count within (days)", hint: "Time to approve or reject a submitted count.", unit: "days", default: 2, min: 1, max: 30 },
  "selling.onlineBuffer": { label: "Pieces kept back from the website", hint: "Stock held back from online sale.", unit: "pieces", default: 2, min: 0, max: 1000 },
  "selling.returnWindowDays": { label: "Customer returns accepted for (days)", hint: "How long a customer may return a purchase.", unit: "days", default: 15, min: 0, max: 365 },
  "selling.deliveryAttempts": { label: "Delivery attempts before return", hint: "Failed tries before a parcel comes back.", unit: "attempts", default: 3, min: 1, max: 10 },
  "selling.lostAfterDays": { label: "Parcel may be lost after (days without news)", hint: "Days without news before support is asked to check with the courier.", unit: "days", default: 10, min: 1, max: 60 },
  "selling.shipWithinDays": { label: "Ship a paid order within (days)", hint: "When a paid order counts as late.", unit: "days", default: 2, min: 1, max: 30 },
  "selling.rupeesPerPoint": { label: "Rupees spent for one loyalty point", hint: "Spend that earns a customer one point.", unit: "₹", default: 100, min: 1, max: 100000 },
  "selling.foundingPointsTimes": { label: "Founding members earn points times", hint: "2 means twice the points of other members.", unit: "times", default: 2, min: 1, max: 10 },
  "selling.foundingMembers": { label: "Founding members at launch", hint: "The first members who join get the Founding tier.", unit: "members", default: 500, min: 0, max: 100000 },
  "selling.goodwillCap": { label: "Goodwill credit per customer in 30 days (₹)", hint: "Store credit given as an apology, today included.", unit: "₹", default: 1000, min: 0, max: 100000 },
  "money.overdueCriticalDays": { label: "Overdue bill turns critical after (days)", hint: "Days past due before a bill is marked critical.", unit: "days", default: 30, min: 1, max: 365 },
  "quality.fabricPointsLimit": { label: "Fabric points allowed per 100 m²", hint: "A roll scoring more is advised for rejection.", unit: "points", default: 40, min: 1, max: 200 },
} as const satisfies Record<string, Def>;
export type PolicyKey = keyof typeof POLICIES;

let readValues: () => Readonly<Partial<Record<PolicyKey, number>>> = () => ({});
/** Where changed values come from. With no source, the defaults apply. Same pattern as setOverrideSource in access.ts. */
export function setPolicySource(read: () => Readonly<Partial<Record<PolicyKey, number>>>): void {
  readValues = read;
}

/** The value in force now. A stored value that fails its check is ignored. */
export function policy(key: PolicyKey): number {
  const value = readValues()[key];
  return value === undefined || policyProblem(key, value) ? POLICIES[key].default : value;
}

/** One sentence when the value is not allowed; undefined when it is fine. */
export function policyProblem(key: PolicyKey, value: number): string | undefined {
  const { min, max, decimals = 0 }: Def = POLICIES[key];
  if (value >= min && value <= max && Number(value.toFixed(decimals)) === value) return undefined;
  return `Enter ${decimals ? `a number with up to ${decimals} decimals` : "a whole number"} from ${min} to ${max}.`;
}
