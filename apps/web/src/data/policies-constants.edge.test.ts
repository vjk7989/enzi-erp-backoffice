// E36.1, temporary: DELETE THIS FILE in story E36.3, which removes these constants from the code.
import { POLICIES } from "@enzi/domain/policy";
import { EXPIRING_DAYS } from "@enzi/domain/procurement/contract";
import { CLAIM_WITHIN_DAYS } from "@enzi/domain/procurement/receipt";
import { INVOICE_TOLERANCE } from "@enzi/domain/procurement/supplier-invoice";
import { OVER_ISSUE_PCT } from "@enzi/domain/procurement/work-order";
import { LOYALTY_RULES } from "@enzi/domain/sales/customer";
import { RETURN_WINDOW_DAYS } from "@enzi/domain/sales/customer-return";
import { MAX_ATTEMPTS } from "@enzi/domain/sales/shipment";
import { DECIDE_WITHIN_DAYS } from "@enzi/domain/stock/count";
import { ONLINE_BUFFER } from "@enzi/domain/stock/ledger";
import { expect, it } from "vitest";
import { OVERDUE_CRITICAL_DAYS } from "@/src/modules/attention/money-items";
import { SHIP_SLA_DAYS } from "@/src/modules/attention/selling-items";

it("every policy default equals the constant it will replace", () => {
  expect(Object.fromEntries(Object.entries(POLICIES).map(([key, p]) => [key, p.default]))).toEqual({
    "invoice.tolerancePct": INVOICE_TOLERANCE.INR.pct,
    "invoice.toleranceInr": INVOICE_TOLERANCE.INR.abs,
    "buying.overIssuePct": OVER_ISSUE_PCT,
    "buying.contractExpiringDays": EXPIRING_DAYS,
    "buying.claimWithinDays": CLAIM_WITHIN_DAYS,
    "stock.countDecideDays": DECIDE_WITHIN_DAYS,
    "selling.onlineBuffer": ONLINE_BUFFER,
    "selling.returnWindowDays": RETURN_WINDOW_DAYS,
    "selling.deliveryAttempts": MAX_ATTEMPTS,
    "selling.shipWithinDays": SHIP_SLA_DAYS,
    "selling.rupeesPerPoint": LOYALTY_RULES.rupeesPerPoint,
    "money.overdueCriticalDays": OVERDUE_CRITICAL_DAYS,
  });
  // One percent covers every currency.
  expect(new Set(Object.values(INVOICE_TOLERANCE).map((t) => t.pct))).toEqual(new Set([POLICIES["invoice.tolerancePct"].default]));
});
