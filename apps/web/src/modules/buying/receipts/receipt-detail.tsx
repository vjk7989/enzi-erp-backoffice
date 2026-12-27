"use client";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import {
  Button,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  EmptyState,
  FieldError,
  HistoryTimeline,
  Skeleton,
  StatusPill,
  Stepper,
  Swatch,
  formatDate,
  formatDateTime,
  formatQty,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { missingDocuments } from "@enzi/domain/warehouse/arrival";
import { arrivalHooks } from "../../warehouse/arrivals/data";
import { poHooks } from "../purchase-orders/data";
import { Attachments } from "../attachments";
import { lineMaxReceivable } from "@enzi/domain/procurement/purchase-order";
import { materialLabel } from "../purchase-orders/format";
import { useMasters } from "../masters";
import { swatchOf, type Columns } from "../purchase-orders/ui";
import { receiptHooks, usePostReceipt, useSetClaim } from "./data";
import { canRaiseReturn, rejectedLines, rejectedStock } from "@enzi/domain/procurement/return-note";
import { canPostReceipt, canSetClaim, claimTotals, NEXT_CLAIMS, receiptProblems, shortQty, type ClaimStatus, type ReceiptLine } from "@enzi/domain/procurement/receipt";
import { receiptRolls } from "@enzi/domain/stock/roll";
import { round3 } from "@enzi/domain/stock/ledger";
import { canRelease, lineSkuIds, receiptStock, type DecisionReason, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { releaseItemsFor, useRelease } from "../../stock/inspection/data";
import { DefectDialog } from "../../stock/inspection/defect-dialog";
import { useMovements } from "../../stock/ledger/data";
import { returnHooks, ALL_ROWS as RETURN_ROWS } from "../returns/data";
import { STATE_LABEL } from "../../stock/overview/views";
import { QC_LABEL, QC_TONE, ReceiptStatusPill } from "./ui";
import { newActionHref, recordHref } from "@/src/shell/links";
import { toastFailure } from "@/src/shell/toast-failure";
import { ALL as ALL_TYPES, defectTypeHooks } from "../../making/defects/data";

export function ReceiptDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user, can } = useSession();
  const { data: types } = defectTypeHooks.useList(ALL_TYPES);
  const m = useMasters();
  const { data: receipt, isLoading } = receiptHooks.useOne(id);
  const { data: po } = poHooks.useOne(receipt?.poId);
  const { data: arrival } = arrivalHooks.useOne(receipt?.arrivalId);
  const post = usePostReceipt();
  const remove = receiptHooks.useRemove();
  const update = receiptHooks.useUpdate();
  const setClaim = useSetClaim();
  const release = useRelease();
  const { data: movements } = useMovements();
  const { data: returns } = returnHooks.useList(RETURN_ROWS);
  const [confirm, setConfirm] = useState<"post" | "delete" | null>(null);
  /** The hold or reject waiting for its reason. */
  const [asking, setAsking] = useState<{ line: ReceiptLine; to: ReleaseTo } | null>(null);
  const back = { label: "Buying · Receipts", href: "/buying/receipts" };

  if (isLoading || m.loading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!receipt) {
    return (
      <EmptyState
        title="We can't find that receipt."
        description="It may have been deleted, or the link is out of date."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to receipts</Link>
          </Button>
        }
      />
    );
  }

  const supplier = m.supplier(po?.supplierId ?? "");
  const where = m.location(receipt.locationId)?.name ?? "—";
  const problems = receipt.status === "draft" && po ? receiptProblems(receipt, po, user, new Set(m.materials.filter((x) => x.kind === "garment").map((x) => x.id))) : [];
  const poLine = (l: ReceiptLine) => po?.lines.find((x) => x.id === l.poLineId);

  const doPost = async () => {
    try {
      const out = await post.mutateAsync(receipt.id);
      toast(`${out.receipt.number} posted. ${out.po.number} is now ${out.po.status.replace("-", " ")}.`);
    } catch (e) {
      toastFailure(e, "That did not post. Try again.");
    }
  };
  const stock = receipt ? receiptStock(movements ?? [], receipt.id) : [];
  const rejected = !!returns && rejectedLines(receipt, movements ?? [], m.materials, returns.items).length > 0;
  // what is wrong with the goods still held or rejected, for a corrective action
  const source = { type: "receipt" as const, id: receipt.id };
  const here = (["held", "rejected"] as const).flatMap((state) => rejectedStock(source, movements ?? [], returns?.items ?? [], state));
  const defectNames = [...new Set(here.flatMap((r) => r.defectTypeIds).flatMap((t) => types?.items.find((x) => x.id === t)?.name ?? []))].join(", ");
  const skusOf = (l: ReceiptLine) => lineSkuIds(l, m.material(l.materialId));
  const decide = async (l: ReceiptLine, to: ReleaseTo, why?: DecisionReason) => {
    const err = await release(releaseItemsFor(stock, skusOf(l), receipt.id, to).map((i) => ({ ...i, ...why })));
    if (!err) toast(`${materialLabel(m.material(l.materialId))}: ${to === "ready" ? "passed" : to === "held" ? "held" : "rejected"}.`);
    return err;
  };
  const pass = async (l: ReceiptLine) => {
    const err = await decide(l, "ready");
    if (err) toast(err);
  };
  const claim = async (to: ClaimStatus) => {
    try {
      await setClaim.mutateAsync({ id: receipt.id, claim: to });
      toast(`Carrier claim: ${to.replace("-", " ")}.`);
    } catch (e) {
      toastFailure(e);
    }
  };
  const doDelete = async () => {
    await remove.mutateAsync(receipt.id);
    toast("Draft receipt deleted.");
    router.push(back.href);
  };

  const columns: Columns<ReceiptLine> = [
    {
      id: "line",
      header: "Line",
      accessorFn: (l) => materialLabel(m.material(l.materialId)),
      cell: ({ row }) => (
        <span className="flex items-center gap-3 py-1.5">
          <Swatch color={swatchOf(m.material(row.original.materialId)?.colour)} size={28} />
          <span className="font-semibold">{materialLabel(m.material(row.original.materialId))}</span>
        </span>
      ),
    },
    {
      id: "ordered",
      header: "Ordered",
      accessorFn: (l) => poLine(l)?.qty ?? 0,
      cell: ({ row }) => formatQty(poLine(row.original)?.qty ?? 0, row.original.uom),
      meta: { numeric: true },
    },
    {
      id: "allowed",
      header: "Up to",
      accessorFn: (l) => (poLine(l) ? lineMaxReceivable(poLine(l)!) : 0),
      cell: ({ row }) => formatQty(poLine(row.original) ? lineMaxReceivable(poLine(row.original)!) : 0, row.original.uom),
      meta: { numeric: true },
    },
    {
      id: "qty",
      header: "This delivery",
      accessorFn: (l) => l.qty,
      cell: ({ row: { original: l } }) =>
        l.stock ? (
          <span className="flex flex-col">
            {formatQty(l.qty, l.uom)}
            {/* all 3 decimals: this is the figure the ledger keeps */}
            <span className="text-xs text-muted-foreground">Into stock: {`${l.stock.qty.toLocaleString("en-IN")} ${l.stock.uom}`}</span>
          </span>
        ) : (
          formatQty(l.qty, l.uom)
        ),
      meta: { numeric: true },
    },
    {
      id: "qc",
      header: "Check",
      accessorFn: (l) => l.qc,
      cell: ({ row }) => {
        const mine = stock.filter((r) => skusOf(row.original).includes(r.skuId));
        const split = (["awaiting-inspection", "ready", "held", "rejected"] as const)
          .map((st) => [st, round3(mine.filter((r) => r.state === st).reduce((t, r) => t + r.qty, 0))] as const)
          .filter(([, n]) => n > 0);
        return (
          <span className="flex flex-col gap-1">
            <StatusPill tone={QC_TONE[row.original.qc]}>{QC_LABEL[row.original.qc]}</StatusPill>
            {split.length > 1 ? <span className="text-xs text-muted-foreground">{split.map(([st, n]) => `${n} ${STATE_LABEL[st].toLowerCase()}`).join(" · ")}</span> : null}
          </span>
        );
      },
    },
    {
      id: "short",
      header: "Short / damaged",
      accessorFn: (l) => shortQty(l) + (l.damagedQty ?? 0),
      cell: ({ row }) => (shortQty(row.original) || row.original.damagedQty ? `${formatQty(shortQty(row.original), row.original.uom)} short · ${formatQty(row.original.damagedQty ?? 0, row.original.uom)} damaged` : "—"),
    },
    ...(receipt.status === "posted" && canRelease(user)
      ? [
          {
            id: "inspect",
            header: "Inspection",
            enableSorting: false,
            accessorFn: () => "",
            cell: ({ row }: { row: { original: ReceiptLine } }) => {
              const l = row.original;
              if (skusOf(l).length === 0) return null;
              const label = materialLabel(m.material(l.materialId));
              return (
                <span className="flex gap-2">
                  {([["ready", "Pass"], ["held", "Hold"], ["rejected", "Reject"]] as const).map(([to, text]) => (
                    <Button key={to} size="sm" variant="outline" aria-label={`${text} ${label}`} disabled={releaseItemsFor(stock, skusOf(l), receipt.id, to).length === 0} onClick={() => (to === "ready" ? void pass(l) : setAsking({ line: l, to }))}>
                      {text}
                    </Button>
                  ))}
                </span>
              );
            },
          },
        ]
      : []),
  ];
  const totals = claimTotals(receipt);
  const rolls = receiptRolls(receipt);
  const rollColumns: Columns<(typeof rolls)[number]> = [
    {
      id: "roll",
      header: "Roll",
      accessorFn: (r) => r.code,
      cell: ({ row }) =>
        receipt.status === "posted" ? (
          <Link href={`/stock/rolls/view?id=${encodeURIComponent(row.original.code)}`} className="font-mono text-primary-text underline">
            {row.original.code}
          </Link>
        ) : (
          <span className="font-mono">{row.original.code}</span>
        ),
    },
    { id: "material", header: "Material", accessorFn: (r) => materialLabel(m.material(r.materialId)) },
    { id: "quantity", header: "Quantity", accessorFn: (r) => r.qty, cell: ({ row }) => formatQty(row.original.qty, row.original.uom), meta: { numeric: true } },
    { id: "dyeLot", header: "Dye lot", accessorFn: (r) => r.dyeLot },
    { id: "shade", header: "Shade", accessorFn: (r) => r.shade ?? "Not set" },
  ];

  const total = receipt.lines.reduce((s, l) => s + l.qty, 0);
  const title = `${formatQty(total, receipt.lines[0].uom)}${receipt.lines.length > 1 ? " across " + receipt.lines.length + " lines" : ""} at ${where}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={receipt.number}
        title={title}
        back={back}
        actions={
          <>
            {receipt.status === "draft" && canPostReceipt(user) ? (
              <>
                <Button disabled={problems.length > 0} onClick={() => setConfirm("post")}>
                  Post this receipt
                </Button>
                <Button variant="destructive" onClick={() => setConfirm("delete")}>
                  Delete draft
                </Button>
              </>
            ) : null}
            {receipt.status === "posted" && canRaiseReturn(user) ? (
              <Button variant="outline" asChild>
                <Link href={`/buying/returns/new?receipt=${receipt.id}`}>Send goods back</Link>
              </Button>
            ) : null}
            {rejected && canRaiseReturn(user) ? (
              <Button variant="outline" asChild>
                <Link href={`/buying/returns/new?receipt=${receipt.id}&kind=rejected`}>Send rejected goods back</Link>
              </Button>
            ) : null}
            {here.length > 0 && po && types && returns && can("inspection.manage") ? (
              <Button variant="outline" asChild>
                <Link href={newActionHref({ supplier: po.supplierId, problem: defectNames ? `${receipt.number}: ${defectNames}` : receipt.number, type: "receipt", source: receipt.id })}>Open corrective action</Link>
              </Button>
            ) : null}
            {po ? (
              <Button variant="outline" asChild>
                <Link href={recordHref("purchase-orders", po.id)}>Open {po.number}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-3">
        <ReceiptStatusPill status={receipt.status} />
        <Stepper steps={["Draft", "Posted"]} current={receipt.status === "draft" ? 0 : 1} />
      </div>
      {arrival && missingDocuments(arrival).length > 0 ? (
        <p role="status" className="text-[13px] font-semibold text-warning">
          Documents still missing for {arrival.number}: {missingDocuments(arrival).join(", ")}.
        </p>
      ) : null}
      {problems.length > 0 ? (
        <div className="flex flex-col gap-1">
          {problems.map((p) => (
            <FieldError key={p}>{p}</FieldError>
          ))}
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <DataTable data={receipt.lines} columns={columns} caption="Posting adds this delivery to what the order has received." />
          {rolls.length > 0 ? <DataTable data={rolls} columns={rollColumns} caption={`Rolls on ${receipt.number}`} /> : null}
        </div>
        <div className="flex flex-col gap-6">
          <DetailPanel
            items={[
              {
                label: "Order",
                value: po ? (
                  <Link href={recordHref("purchase-orders", po.id)} className="font-mono font-semibold text-primary-text underline">
                    {po.number}
                  </Link>
                ) : (
                  "—"
                ),
              },
              ...(arrival
                ? [
                    {
                      label: "Arrival",
                      value: (
                        <Link href={recordHref("arrivals", arrival.id)} className="font-mono font-semibold text-primary-text underline">
                          {arrival.number}
                        </Link>
                      ),
                    },
                  ]
                : []),
              { label: "Supplier", value: supplier?.name ?? "—" },
              { label: "Received at", value: where },
              { label: "Arrived", value: formatDate(receipt.receivedOn) },
              { label: "Recorded by", value: receipt.receivedBy || "—" },
              { label: "Notes", value: receipt.notes || "—" },
            ]}
          />
          {receipt.status === "posted" && totals.short + totals.damaged > 0 ? (
            <DetailPanel
              items={[
                { label: "Short", value: String(totals.short) },
                { label: "Damaged", value: String(totals.damaged) },
                { label: "Carrier claim", value: (receipt.claim ?? "none").replace("-", " ") },
                ...(canSetClaim(user)
                  ? [
                      {
                        label: "Set claim",
                        value: (
                          <span className="flex flex-wrap gap-2">
                            {NEXT_CLAIMS[receipt.claim ?? "none"].map((c) => (
                                <Button key={c} size="sm" variant="outline" onClick={() => void claim(c)}>
                                  Mark as {c.replace("-", " ")}
                                </Button>
                              ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          ) : null}
          <Attachments items={receipt.attachments} canEdit={canPostReceipt(user)} by={user.name} onChange={(attachments) => update.mutateAsync({ id: receipt.id, patch: { attachments } }).then(() => undefined)} />
          <HistoryTimeline entries={receipt.history.map((h) => ({ at: formatDateTime(h.at), text: `${h.text} · ${h.by}` }))} />
        </div>
      </div>
      {asking && (
        <DefectDialog
          title={`${asking.to === "held" ? "Hold" : "Reject"} ${materialLabel(m.material(asking.line.materialId))}`}
          onSave={(why) => decide(asking.line, asking.to, why)}
          onClose={() => setAsking(null)}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={confirm === "delete" ? "Delete this draft?" : `Post ${receipt.number}?`}
        description={
          confirm === "delete"
            ? "The draft is removed. The order is not affected."
            : `The ${formatQty(total, receipt.lines[0].uom)} is added to what ${po?.number ?? "the order"} has received, and the order's status follows.`
        }
        confirmLabel={confirm === "delete" ? "Delete the draft" : "Post this receipt"}
        destructive={confirm === "delete"}
        onConfirm={() => void (confirm === "delete" ? doDelete() : doPost())}
      />
    </div>
  );
}
