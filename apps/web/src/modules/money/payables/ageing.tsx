"use client";

import { AGEING_BUCKETS, type AgeingBucket, type ageingOf, type CurrencyAgeing } from "@enzi/domain/finance/payables";
import { formatMinor } from "@enzi/domain/finance/money";
import { EmptyState } from "@enzi/ui";

const HEAD: Record<AgeingBucket | "total", string> = {
  notDue: "Not due",
  d1to30: "1–30",
  d31to60: "31–60",
  d61to90: "61–90",
  d90plus: "90+",
  total: "Total",
};
const COLS = [...AGEING_BUCKETS, "total"] as const;

/** What we owe, per currency and supplier, by days past due. */
export function Ageing({ ageing, supplierName }: { ageing: CurrencyAgeing[]; supplierName: (id: string) => string }) {
  return (
    <AgeingTables
      ageing={ageing.map((c) => ({ ...c, parties: c.suppliers.map((s) => ({ ...s, partyId: s.supplierId })) }))}
      partyName={supplierName}
      heading="Supplier"
      caption="AP ageing"
      empty={{ title: "Nothing is owed", description: "No approved or held invoices and no open credits." }}
    />
  );
}

/** One ageing table per currency. `heading` names the party column; `caption` names the table for screen readers. */
export function AgeingTables({
  ageing,
  partyName,
  heading,
  caption,
  empty,
}: {
  ageing: ReturnType<typeof ageingOf>;
  partyName: (id: string) => string;
  heading: string;
  caption: string;
  empty: { title: string; description: string };
}) {
  if (ageing.length === 0) return <EmptyState {...empty} />;
  return (
    <div className="flex flex-col gap-6">
      {ageing.map((c) => (
        <section key={c.currency} aria-label={`Ageing in ${c.currency}`}>
          <h3 className="mb-2 text-sm font-semibold">{c.currency}</h3>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">{`${caption} in ${c.currency}`}</caption>
              <thead>
                <tr className="bg-track text-left">
                  <th className="px-3 py-2">{heading}</th>
                  {COLS.map((k) => (
                    <th key={k} className="px-3 py-2 text-right">
                      {HEAD[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.parties.map((s) => (
                  <tr key={s.partyId} className="border-t border-border">
                    <td className="px-3 py-2">{partyName(s.partyId)}</td>
                    {COLS.map((k) => (
                      <td key={k} className="px-3 py-2 text-right tabular-nums">
                        {formatMinor(s[k], c.currency)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-semibold">
                  <td className="px-3 py-2">Total</td>
                  {COLS.map((k) => (
                    <td key={k} className="px-3 py-2 text-right tabular-nums">
                      {formatMinor(c.totals[k], c.currency)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
