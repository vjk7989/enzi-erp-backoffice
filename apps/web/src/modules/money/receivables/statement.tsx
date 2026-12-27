"use client";

import { localToday } from "@enzi/domain/dates";
import { customerStatementRows, type CustomerStatementKind } from "@enzi/domain/finance/receivables";
import { runningStatement } from "@enzi/domain/finance/vendor-statement";
import { Button, DataTable, EmptyState, ErrorState, Field, Input, SelectFilter } from "@enzi/ui";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { StatementTables } from "../payables/statement";
import { useReceivables } from "./data";

const DOCUMENT: Record<CustomerStatementKind, string> = {
  invoice: "Invoice",
  "credit-note": "Credit note",
  receipt: "Receipt",
  "write-off": "Write-off",
  cancellation: "Cancellation",
};

/** Money › Receivables › Statement: one customer's invoices, credit notes, receipts and write-offs with what they owe after each. */
export function CustomerStatement({ customer }: { customer?: string }) {
  const r = useReceivables();
  const [customerId, setCustomerId] = useState(customer ?? "");
  const today = localToday();
  const year = Number(today.slice(0, 4));
  const fyStart = `${today.slice(5, 7) >= "04" ? year : year - 1}-04-01`;
  const [fromInput, setFrom] = useState(fyStart);
  const [toInput, setTo] = useState(today);
  const from = fromInput || fyStart;
  const to = toInput || today;
  const chosen = r.customers.find((c) => c.id === customerId);
  const s = runningStatement(customerStatementRows(customerId, r.invoices, r.notes, r.receipts), from, to, "debit");
  const statement = { ...s, currency: "INR", rows: s.rows.map((row) => ({ ...row, document: DOCUMENT[row.kind] })) };

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title={chosen ? `Statement of ${chosen.name}` : "Customer statement"}
        subtitle="Invoices, credit notes and receipts, with what the customer owes after each."
        back={{ label: "Receivables", href: "/money/receivables" }}
        actions={
          chosen && (
            <Button variant="outline" className="print:hidden" onClick={() => window.print()}>
              Print
            </Button>
          )
        }
      />
      <div className="mt-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-4 print:hidden">
          <SelectFilter
            label="Customer"
            allLabel="No customer"
            options={r.customers.map((c) => ({ value: c.id, label: c.name }))}
            value={customerId || "all"}
            onValueChange={(v) => setCustomerId(v === "all" ? "" : v)}
          />
          <Field label="From" htmlFor="statement-from">
            <Input id="statement-from" type="date" value={fromInput} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To" htmlFor="statement-to">
            <Input id="statement-to" type="date" value={toInput} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {r.failed ? (
          <ErrorState message="The statement could not be loaded." onRetry={r.refetch} />
        ) : r.loading ? (
          <DataTable caption="Statement" data={[]} columns={[]} loading />
        ) : !chosen ? (
          <EmptyState title="Choose a customer." />
        ) : (
          <StatementTables partyId={customerId} from={from} to={to} statements={[statement]} />
        )}
      </div>
    </>
  );
}
