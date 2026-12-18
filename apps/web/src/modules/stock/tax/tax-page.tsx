"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { nextChange, rateText, ruleOn, type HsnCode } from "@enzi/domain/product/hsn";
import { Button, DataTable } from "@enzi/ui";
import { useState, type ComponentProps } from "react";

import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { PageHeader } from "@/src/shell/page-header";
import { useProductTree } from "../product-setup/data";
import { ALL, stylesHooks } from "../styles/data";
import { useHsnCodes } from "./data";
import { HsnDialog } from "./hsn-dialog";
import { MoveHsnDialog } from "./move-hsn-dialog";
import { RateChangeDialog } from "./rate-change-dialog";

type Columns = ComponentProps<typeof DataTable<HsnCode>>["columns"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function TaxPage() {
  const { user } = useSession();
  const manage = can(user, "money.post");
  const { codes } = useHsnCodes();
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const { departments } = useProductTree();
  const { materials } = useMasters();
  const [editing, setEditing] = useState<HsnCode | "new" | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [bulk, setBulk] = useState<"rate" | "move" | null>(null);
  const today = localToday();

  const usedBy = (code: string) => {
    const parts = [
      [styles.filter((s) => s.hsn === code).length, "style", "styles"],
      [departments.filter((d) => d.hsn === code).length, "department", "departments"],
      [materials.filter((m) => m.hsn === code).length, "material", "materials"],
    ] as const;
    const used = parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many));
    return used.length ? used.join(" · ") : "Not used";
  };

  const columns: Columns = [
    { accessorKey: "code", header: "HSN code", cell: ({ row: { original: r } }) => <span className="font-mono">{r.code}</span> },
    { accessorKey: "description", header: "Description" },
    {
      id: "rate",
      header: "Rate today",
      accessorFn: (r) => {
        const hit = ruleOn(r, today);
        return "rule" in hit ? rateText(hit.rule) : hit.problem;
      },
    },
    { id: "next", header: "Next change", accessorFn: (r) => nextChange(r, today) },
    { id: "used", header: "Used by", cell: ({ row: { original: r } }) => usedBy(r.code) },
    ...(manage
      ? [
          {
            id: "edit",
            header: "",
            cell: ({ row: { original: r } }: { row: { original: HsnCode } }) => (
              <Button variant="outline" onClick={() => setEditing(r)}>
                Edit {r.code}
              </Button>
            ),
          },
        ]
      : []),
  ] as Columns;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Tax master"
        subtitle="HSN codes and their GST rates. Sales use the rate in force on the sale date."
        back={{ label: "Stock · Styles and sizes", href: "/stock/styles" }}
        actions={
          manage && (
            <>
              {ticked.length > 0 && <Button onClick={() => setBulk("rate")}>Change rate for {plural(ticked.length, "code")}</Button>}
              <Button variant="outline" onClick={() => setBulk("move")}>
                Move styles
              </Button>
              <Button onClick={() => setEditing("new")}>Add HSN code</Button>
            </>
          )
        }
      />
      {!manage && <p className="text-sm text-muted-foreground">Only finance and the founder can change the tax master.</p>}
      <DataTable
        data={codes}
        columns={columns}
        caption="HSN codes"
        searchable
        emptyText="No HSN codes yet."
        selection={manage ? { selected: ticked, onChange: setTicked, rowId: (r) => r.code, label: (r) => `Select ${r.code}` } : undefined}
      />
      {editing && <HsnDialog record={editing === "new" ? undefined : editing} others={editing === "new" ? codes : codes.filter((c) => c.id !== editing.id)} onClose={() => setEditing(null)} />}
      {bulk === "rate" && (
        <RateChangeDialog codes={codes.filter((c) => ticked.includes(c.code))} styleCount={(c) => styles.filter((s) => s.hsn === c).length} onClose={() => setBulk(null)} />
      )}
      {bulk === "move" && <MoveHsnDialog codes={codes} styles={styles} departments={departments} onClose={() => setBulk(null)} />}
    </div>
  );
}
