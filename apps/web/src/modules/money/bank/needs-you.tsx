"use client";

import type { BankLine } from "@enzi/domain/finance/bank-match";
import type { BankRule } from "@enzi/domain/finance/bank-rule";
import { amountText } from "@enzi/domain/finance/chart";
import { Button, DataTable } from "@enzi/ui";
import { useMemo } from "react";

export type OpenRow = {
  line: BankLine;
  /** The best entries for the line (a sure proposal, or else the nearest one), or what a rule says to post. */
  suggestion?: { journals: string[]; amountMinor: number; text: string; rule?: BankRule };
};

type Props = {
  rows: OpenRow[];
  currency: string | undefined;
  manage: boolean;
  onAccept: (row: OpenRow) => void;
  onMatch: (row: OpenRow) => void;
};

/** The statement lines still open, each with its best suggestion. */
export function NeedsYou({ rows, currency, manage, onAccept, onMatch }: Props) {
  const label = (l: BankLine) => `${l.description}, ${l.date}, ${amountText(l.amountMinor, currency)}`;
  // By line, not by place: an accepted line's button must not become the next line's.
  const data = useMemo(() => rows.map((r) => ({ ...r, id: r.line.id })), [rows]);
  return (
    <DataTable
      caption="Needs you"
      data={data}
      emptyText="Every line is matched."
      columns={[
        { id: "date", header: "Date", accessorFn: (r) => r.line.date },
        { id: "description", header: "Description", accessorFn: (r) => r.line.description },
        { id: "amount", header: "Amount", accessorFn: (r) => amountText(r.line.amountMinor, currency) },
        {
          id: "suggestion",
          header: "Suggestion",
          accessorFn: (r) => {
            if (!r.suggestion) return "None";
            return r.suggestion.rule ? r.suggestion.text : `${r.suggestion.text} (${amountText(r.suggestion.amountMinor, currency)})`;
          },
        },
        ...(manage
          ? [
              {
                id: "actions",
                header: "Actions",
                cell: ({ row: { original: r } }: { row: { original: OpenRow } }) => (
                  <span className="flex gap-2">
                    {r.suggestion && (
                      <Button size="sm" aria-label={`Accept ${label(r.line)}`} onClick={() => onAccept(r)}>
                        Accept
                      </Button>
                    )}
                    <Button size="sm" variant="outline" aria-label={`Match ${label(r.line)}`} onClick={() => onMatch(r)}>
                      Match
                    </Button>
                  </span>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}
