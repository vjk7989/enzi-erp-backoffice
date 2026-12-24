"use client";

import type { BankLine } from "@enzi/domain/finance/bank-match";
import { amountText } from "@enzi/domain/finance/chart";
import { Button, DataTable } from "@enzi/ui";
import Link from "next/link";

import { useUsers } from "@/src/data/users";
import { recordHref } from "@/src/shell/links";

type Props = { rows: BankLine[]; currency: string | undefined; manage: boolean; onUndo: (line: BankLine) => void };

/** The matched lines, with their journals and who matched them. */
export function Matched({ rows, currency, manage, onUndo }: Props) {
  const users = useUsers();
  return (
    <DataTable
      caption="Matched"
      data={rows}
      emptyText="No line is matched yet."
      columns={[
        { id: "date", header: "Date", accessorFn: (l) => l.date },
        { id: "description", header: "Description", accessorFn: (l) => l.description },
        { id: "amount", header: "Amount", accessorFn: (l) => amountText(l.amountMinor, currency) },
        {
          id: "journals",
          header: "Journals",
          accessorFn: (l) => l.match?.journals.join(", "),
          cell: ({ row: { original: l } }) => (
            <span className="flex flex-col">
              {l.match?.journals.map((n) => (
                <Link key={n} href={recordHref("journals", n)} className="text-primary-text underline">
                  {n}
                </Link>
              ))}
            </span>
          ),
        },
        {
          id: "by",
          header: "Matched by",
          accessorFn: (l) => (l.match?.by === "system" ? "Matched by the system" : (users.find((u) => u.id === l.match?.by)?.name ?? l.match?.by)),
        },
        ...(manage
          ? [
              {
                id: "actions",
                header: "Actions",
                cell: ({ row: { original: l } }: { row: { original: BankLine } }) => (
                  <Button size="sm" variant="outline" aria-label={`Undo ${l.description}, ${l.date}, ${amountText(l.amountMinor, currency)}`} onClick={() => onUndo(l)}>
                    Undo
                  </Button>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}
