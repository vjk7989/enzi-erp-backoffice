import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// existing, migrate when touched (ADR-211/212)
const RAW_HTML_TODAY = [
  "src/modules/buying/returns/supplier-credit-dialog.tsx",
  "src/modules/money/payables/credit-actions.tsx",
  "src/modules/stock/styles/style-detail.tsx",
  "src/modules/warehouse/transfer-docs/transfer-doc.tsx",
  "src/modules/buying/attachments.tsx",
  "src/modules/buying/purchase-orders/po-print.tsx",
  "src/modules/buying/purchase-orders/work-order-panel.tsx",
  "src/modules/buying/quotes/compare.tsx",
  "src/modules/buying/quotes/form.tsx",
  "src/modules/buying/quotes/rfq-print.tsx",
  "src/modules/buying/send-dialog.tsx",
  "src/modules/making/inspections/record.tsx",
  "src/modules/making/job-work/challan.tsx",
  "src/modules/making/production-orders/job-dialogs.tsx",
  "src/modules/making/production-orders/stage-report-dialog.tsx",
  "src/modules/money/payables/ageing.tsx",
  "src/modules/money/payment-runs/make-dialog.tsx",
  "src/modules/money/reports/pnl.tsx",
  "src/modules/money/reports/store-pnl.tsx",
  "src/modules/money/store-money/day-close.tsx",
  "src/modules/search/global-search.tsx",
  "src/modules/selling/customers/enrol-dialog.tsx",
  "src/modules/selling/promotions/promotion-form.tsx",
  "src/modules/selling/shipments/fulfil-panel.tsx",
  "src/modules/selling/shipments/packing-slip.tsx",
  "src/modules/selling/tax-invoices/tax-invoice-print.tsx",
  "src/modules/selling/tax-invoices/tax-invoice-view.tsx",
  "src/modules/selling/till/close-dialog.tsx",
  "src/modules/selling/till/sale-view.tsx",
  "src/modules/selling/till/session-view.tsx",
  "src/modules/settings/audit-page.tsx",
  "src/modules/settings/roles-page.tsx",
  "src/modules/stock/counts/count-detail.tsx",
  "src/modules/stock/counts/count-form.tsx",
  "src/modules/stock/counts/plans.tsx",
  "src/modules/stock/inspection/inspection-queue.tsx",
  "src/modules/stock/locations/location-form.tsx",
  "src/modules/stock/locations/opening-stock.tsx",
  "src/modules/stock/overview/lookbook.tsx",
  "src/modules/stock/sku/sku-detail.tsx",
  "src/modules/warehouse/arrivals/arrival-form.tsx",
  "src/modules/warehouse/order-picks/order-picks.tsx",
  "src/modules/warehouse/transfer-batches/batch-form.tsx",
];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_", argsIgnorePattern: "^_", ignoreRestSiblings: true }] } },
  {
    files: ["src/modules/**/*.tsx"],
    ignores: ["src/modules/**/*.test.tsx", ...RAW_HTML_TODAY],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name=/^(table|button|input|select|textarea)$/]",
          message: "Use the @enzi/ui component (see packages/ui/CATALOG.md).",
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
