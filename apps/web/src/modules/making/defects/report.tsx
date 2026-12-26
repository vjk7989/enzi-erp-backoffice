"use client";

import { localToday } from "@enzi/domain/dates";
import { DEFECT_GROUPS } from "@enzi/domain/production/defect-type";
import { REPORT_UNITS, defectReport, defectTotals, type DefectReportRow, type ReportUnit } from "@enzi/domain/production/defect-report";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, EmptyState, Field, FieldError, Input, SelectFilter, SimpleTable, Skeleton } from "@enzi/ui";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";

import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { receiptHooks } from "../../buying/receipts/data";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { MOVEMENTS_KEY, ledgerRepo } from "../../stock/ledger/data";
import { inspectionHooks } from "../inspections/data";
import { productionOrderHooks } from "../production-orders/data";
import { ALL, defectTypeHooks } from "./data";

/** Stands for "no supplier" in the filter, which needs a value. */
const NONE = "none";
const label = (group: string) => group.charAt(0).toUpperCase() + group.slice(1);

export function DefectReport() {
  const m = useMasters();
  const types = defectTypeHooks.useList(ALL);
  const inspections = inspectionHooks.useList(ALL);
  const orders = productionOrderHooks.useList(ALL);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  // In ledger order, which the report needs to tell where held pieces went.
  const movements = useQuery({ queryKey: [MOVEMENTS_KEY, "ledger-order"], queryFn: async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items });
  const year = localToday().slice(0, 4);
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [supplier, setSupplier] = useState("all");
  const [group, setGroup] = useState("all");
  /** The row whose inspections are listed. */
  const [opened, setOpened] = useState<DefectReportRow>();
  /** The button that opened the list, to hand focus back to. */
  const opener = useRef<HTMLElement>(null);

  const invalid = from !== "" && to !== "" && to < from;
  const queries = [types, inspections, orders, receipts, pos, movements];
  const loading = m.loading || queries.some((q) => q.isPending);
  const failed = queries.some((q) => q.isError);
  const all = invalid
    ? []
    : defectReport({
        inspections: inspections.data?.items ?? [],
        productionOrders: orders.data?.items ?? [],
        movements: movements.data ?? [],
        receipts: receipts.data?.items ?? [],
        pos: pos.data?.items ?? [],
        suppliers: m.suppliers,
        types: types.data?.items ?? [],
        from,
        to,
      });
  const typeOf = (r: DefectReportRow) => types.data?.items.find((t) => t.id === r.typeId);
  const typeName = (r: DefectReportRow) => typeOf(r)?.name ?? "Not typed";
  const nameOf = (id: string) => (id === NONE ? "No supplier" : m.supplierName(id));
  const supplierName = (r: DefectReportRow) => nameOf(r.supplierId ?? NONE);
  const rows = all.filter((r) => (supplier === "all" || (r.supplierId ?? NONE) === supplier) && (group === "all" || typeOf(r)?.group === group));
  const total = defectTotals(rows);
  // The chosen supplier stays an option when the period has nothing from them, so the box still says who is filtered.
  const supplierIds = new Set([...all.map((r) => r.supplierId ?? NONE), ...(supplier === "all" ? [] : [supplier])]);
  const suppliers = [...supplierIds].map((id) => ({ value: id, label: nameOf(id) }));

  // Only the units in sight get a column; pieces when there is nothing at all.
  const units = (side: "held" | "rejected"): ReportUnit[] => {
    const present = REPORT_UNITS.filter((u) => total[side][u]);
    return present.length ? present : ["pcs"];
  };
  const quantities = (["held", "rejected"] as const).flatMap((side) => units(side).map((u) => ({ key: `${side}-${u}`, header: `${label(side)} (${u})`, side, u })));
  const headers = ["Defect type", "Supplier", "Defects found", ...quantities.map((q) => q.header)];
  const values = (r: Pick<DefectReportRow, "found" | "held" | "rejected">) => [r.found, ...quantities.map((q) => r[q.side][q.u] ?? 0)];
  const cells = (name: string, who: string, r: Parameters<typeof values>[0]) =>
    Object.fromEntries([name, who, ...values(r).map((n) => n.toLocaleString("en-IN"))].map((v, n) => [n, v]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Making"
        title="Defect report"
        subtitle="Which defects happen most. Defects found are pieces in inspection samples; held and rejected are stock."
        back={{ label: "Defect types", href: "/making/defects" }}
        actions={
          <Button
            variant="outline"
            disabled={loading || failed || rows.length === 0}
            onClick={() => downloadCsv("defect-report.csv", toCsv(headers, rows.map((r) => [typeName(r), supplierName(r), ...values(r)])))}
          >
            Export CSV
          </Button>
        }
      />
      <div className="flex flex-wrap items-end gap-4">
        <Field label="From" htmlFor="dr-from">
          <Input id="dr-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" htmlFor="dr-to">
          <Input id="dr-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <SelectFilter label="Supplier" allLabel="All suppliers" options={suppliers} value={supplier} onValueChange={setSupplier} />
        <SelectFilter label="Group" allLabel="All groups" options={DEFECT_GROUPS.map((g) => ({ value: g, label: label(g) }))} value={group} onValueChange={setGroup} />
      </div>
      {invalid ? (
        <FieldError>The end date is before the start date.</FieldError>
      ) : failed ? (
        <FieldError>The report could not be loaded. Reload the page.</FieldError>
      ) : loading ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        // Rows in the period but none here means a filter hid them.
        <EmptyState title={all.length ? "No defects for these filters in this period." : "No defects in this period."} />
      ) : (
        <SimpleTable
          caption="Defect report"
          columns={[...headers.map((header, n) => ({ key: String(n), header, align: n > 1 ? ("right" as const) : ("left" as const) })), { key: "open", header: "Inspections" }]}
          rows={rows.map((r) => ({
            ...cells(typeName(r), supplierName(r), r),
            open: r.inspectionIds.length ? (
              <Button
                variant="link"
                size="sm"
                aria-label={`Inspections for ${typeName(r)}, ${supplierName(r)}`}
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setOpened(r);
                }}
              >
                {r.inspectionIds.length}
              </Button>
            ) : null,
          }))}
          footer={[cells("Total", "", total)]}
        />
      )}
      {opened && (
        <Dialog open onOpenChange={(open) => !open && setOpened(undefined)}>
          <DialogContent
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              opener.current?.focus();
            }}
          >
            <DialogTitle className="font-display text-base font-semibold">{typeName(opened)}</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">Inspections that found it, {supplierName(opened)}.</DialogDescription>
            <ul className="flex flex-col gap-1">
              {opened.inspectionIds.map((id) => (
                <li key={id}>
                  <Link href={recordHref("inspections", id)} className="font-mono text-primary-text underline">
                    {inspections.data?.items.find((i) => i.id === id)?.number ?? id}
                  </Link>
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
