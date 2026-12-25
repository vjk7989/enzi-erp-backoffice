"use client";

import { STOCK_STATES, type Movement, type StockState } from "@enzi/domain/stock/ledger";
import { fieldsFor } from "@enzi/domain/product/attributes";
import { levelPath } from "@enzi/domain/product/hierarchy";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, EmptyState, Swatch, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { can } from "@enzi/domain/access";
import { useSession } from "@/src/data/session";
import { CustomsChange } from "../inspection/customs-change";
import { useMovements } from "../ledger/data";
import { STATE_LABEL, PLACE_STATES, availability } from "../overview/views";
import { useStockData } from "../overview/use-stock";
import { receiptHooks } from "../../buying/receipts/data";
import { adjustmentHooks, ALL as ALL_DOCS, adjustmentHref } from "../adjustments/data";
import { countHooks, countHref } from "../counts/data";
import { transferHooks } from "../transfers/data";
import { useProductTree } from "../product-setup/data";
import { canManageStyles } from "../styles/access";
import { SkuValuesDialog } from "./sku-values-dialog";
import { PageHeader } from "@/src/shell/page-header";
import { recordHref, skuHref } from "@/src/shell/links";
import { policy } from "@enzi/domain/policy";

const kindLabel = (k: string) => k[0].toUpperCase() + k.slice(1).replace(/-/g, " ");

function Num({ n, href }: { n: number; href: string }) {
  return n === 0 ? <span>0</span> : (
    <Link href={href} className="font-semibold text-primary-text underline">
      {n}
    </Link>
  );
}

export function SkuDetail({ id }: { id: string }) {
  const params = useSearchParams();
  const place = params.get("place") || undefined;
  const stateParam = params.get("state");
  const state = (STOCK_STATES as readonly string[]).includes(stateParam ?? "") ? (stateParam as StockState) : undefined;
  const data = useStockData();
  const tree = useProductTree();
  const [editing, setEditing] = useState(false);
  const { user } = useSession();
  const history = useMovements({
    skuId: id,
    ...(place ? { locationId: place } : {}),
    ...(state ? { state } : {}),
  });

  const transfers = transferHooks.useList(ALL_DOCS).data?.items;
  const adjustments = adjustmentHooks.useList(ALL_DOCS).data?.items;
  const counts = countHooks.useList(ALL_DOCS).data?.items;
  const receipts = receiptHooks.useList({ pageSize: 10_000 }).data?.items;
  /** The document a movement came from: its number and page; undefined when it is not one we can find. */
  const refDoc = (m: Movement): { label: string; href: string } | undefined => {
    const find = <T extends { id: string; number?: string }>(list: T[] | undefined) => list?.find((d) => d.id === m.refId);
    const doc = m.refType === "transfer" ? find(transfers) : m.refType === "adjustment" ? find(adjustments) : m.refType === "count" ? find(counts) : m.refType === "receipt" ? find(receipts) : undefined;
    if (!doc?.number) return undefined;
    const href = m.refType === "transfer" ? recordHref("transfers", doc.id) : m.refType === "adjustment" ? adjustmentHref(doc.id) : m.refType === "count" ? countHref(doc.id) : recordHref("receipts", doc.id);
    return { label: doc.number, href };
  };

  if (data.loading) return <PageHeader eyebrow="Stock" title="SKU" />;
  const sku = data.skus.find((s) => s.id === id);
  const style = sku && data.styles.find((s) => s.id === sku.styleId);
  if (!sku || !style) {
    return (
      <EmptyState
        title="We could not find this SKU."
        action={
          <Link href="/stock" className="text-sm font-medium text-primary-text underline">
            Back to stock
          </Link>
        }
      />
    );
  }

  const path = style.departmentId ? levelPath(style.departmentId, tree) : null;
  const detailFields =
    path && !tree.isPending
      ? fieldsFor({ divisionId: path.division.id, sectionId: path.section.id, departmentId: path.department.id, requiredKeys: path.department.requiredKeys }, tree.fields, "sku")
      : [];
  const savedValues = style.skuAttributes?.[sku.id] ?? {};
  const placeName = (pid: string) => data.locations.find((l) => l.id === pid)?.name ?? pid;
  const ownerName = (oid: string) => data.companies.find((c) => c.id === oid)?.name ?? oid;
  const avail = availability(data.rows, id, data.locations);
  const movements = history.data ?? [];
  const atCustoms = can(user, "stock.adjust")
    ? [...new Set(data.rows.filter((r) => r.skuId === id && r.ownerId === "co-sg" && r.state === "ready" && data.locations.find((l) => l.id === r.locationId)?.country === "India").map((r) => r.locationId))].map((locationId) => ({
        locationId,
        qty: data.rows.filter((r) => r.skuId === id && r.ownerId === "co-sg" && r.state === "ready" && r.locationId === locationId).reduce((s, r) => s + r.qty, 0),
      }))
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={style.name}
        title={`${sku.colour.name} · ${sku.size}`}
        subtitle={sku.code}
        back={{ label: "Stock", href: "/stock" }}
      />
      {detailFields.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Details</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
              {detailFields.map((f) => {
                const v = savedValues[f.key];
                return (
                  <div key={f.key} className="contents">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="m-0">{v === undefined || String(v).trim() === "" ? "Not set" : String(v)}</dd>
                  </div>
                );
              })}
            </dl>
            {canManageStyles(user) && (
              <div>
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit details</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {editing && <SkuValuesDialog style={style} sku={sku} fields={detailFields} onClose={() => setEditing(false)} />}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2">
              <Swatch color={sku.colour.swatch} />
              Why {avail.sellable} and not {avail.onHand}
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {avail.sellable} can be sold online out of {avail.onHand} pieces on hand. Ready pieces are already net of reserved ones; online keeps the last {policy("selling.onlineBuffer")} ready pieces back.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Pieces per place and state</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col">Place</th>
                  {PLACE_STATES.map((s) => (
                    <th key={s} scope="col">{STATE_LABEL[s]}</th>
                  ))}
                  <th scope="col">Online buffer</th>
                  <th scope="col">Sellable</th>
                </tr>
              </thead>
              <tbody>
                {avail.places.map((p) => (
                  <tr key={p.place.id}>
                    <th scope="row" className="text-left font-medium">
                      {p.place.name}
                      {!p.selling && <span className="text-muted-foreground"> (not a selling place)</span>}
                    </th>
                    {PLACE_STATES.map((s) => (
                      <td key={s}>
                        <Num n={p.counts[s]} href={skuHref(id, { place: p.place.id, state: s })} />
                      </td>
                    ))}
                    <td>
                      <Num n={p.buffer} href={skuHref(id, { place: p.place.id, state: "ready" })} />
                    </td>
                    <td className="font-bold">
                      <Num n={p.sellable} href={skuHref(id, { place: p.place.id, state: "ready" })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      {atCustoms.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Ready stock owned by ENZI Singapore in India</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {atCustoms.map((r) => (
              <div key={r.locationId} className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  {r.qty} ready at {placeName(r.locationId)}
                </span>
                <CustomsChange skuId={id} locationId={r.locationId} country="India" state="ready" max={r.qty} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Movement history</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {(place || state) && (
            <p className="text-sm">
              Showing {place ? placeName(place) : "all places"}, {state ? STATE_LABEL[state].toLowerCase() : "all states"}.{" "}
              <Link href={skuHref(id)} className="font-medium text-primary-text underline">
                Show everything
              </Link>
            </p>
          )}
          <DataTable<Movement>
            data={movements}
            caption={`${movements.length} movements, newest first`}
            emptyText="No movements match."
            columns={[
              { id: "kind", header: "Kind", enableSorting: false, accessorFn: (m) => kindLabel(m.kind) },
              { id: "qty", header: "Pieces", enableSorting: false, accessorFn: (m) => (m.qty > 0 ? `+${m.qty}` : `${m.qty}`) },
              { id: "state", header: "State", enableSorting: false, accessorFn: (m) => STATE_LABEL[m.state] },
              { id: "place", header: "Place", enableSorting: false, accessorFn: (m) => placeName(m.locationId) },
              { id: "bin", header: "Bin", enableSorting: false, accessorFn: (m) => m.binId ?? "" },
              { id: "lot", header: "Lot", enableSorting: false, accessorFn: (m) => m.lotId ?? "" },
              { id: "owner", header: "Owner", enableSorting: false, accessorFn: (m) => ownerName(m.ownerId) },
              { id: "ref", header: "Ref", enableSorting: false, accessorFn: (m) => refDoc(m)?.label ?? [m.refType, m.refId].filter(Boolean).join(" "),
                cell: ({ row }) => {
                  const m = row.original;
                  const doc = refDoc(m);
                  return doc ? <Link href={doc.href} className="font-mono text-[13px] text-primary-text underline">{doc.label}</Link> : [m.refType, m.refId].filter(Boolean).join(" ");
                },
              },
              { accessorKey: "by", header: "By", enableSorting: false },
              { id: "at", header: "Date", enableSorting: false, accessorFn: (m) => formatDateTime(m.at) },
            ]}
          />
        </CardContent>
      </Card>
    </div>
  );
}
