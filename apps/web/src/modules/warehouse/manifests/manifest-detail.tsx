"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, ScanField, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/src/data/session";
import { shipmentHooks } from "@/src/modules/selling/shipments/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { manifestHooks, useManifestAction } from "./data";

export function ManifestDetail({ id }: { id: string }) {
  const { can } = useSession();
  const act = useManifestAction();
  const { data: manifest, isPending } = manifestHooks.useOne(id);
  const { data: shipments } = shipmentHooks.useList({ pageSize: 10_000 });
  const [error, setError] = useState("");
  const busy = useRef(false);

  if (isPending) return <PageHeader eyebrow="Warehouse" title="Manifest" />;
  if (!manifest) {
    return (
      <EmptyState
        title="We could not find this manifest."
        action={
          <Link href="/warehouse/manifests" className="text-sm font-medium text-primary-text underline">
            Back to manifests
          </Link>
        }
      />
    );
  }
  const open = manifest.status === "open";
  const editable = open && can("order.fulfil");
  const numberOf = (sid: string) => shipments?.items.find((s) => s.id === sid)?.number ?? sid;
  const go = async (op: Parameters<typeof act>[0]) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await act(op);
      setError(r.ok ? "" : r.error);
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${manifest.courier} (demo)`}
        title={manifest.number}
        subtitle={open ? "Open" : `Closed ${manifest.closedAt ? formatDateTime(manifest.closedAt) : ""}`}
        back={{ label: "Warehouse · Manifests", href: "/warehouse/manifests" }}
        actions={
          editable && (
            <Button onClick={() => go({ kind: "close", id })} disabled={manifest.shipmentIds.length === 0}>
              Close and hand over (demo)
            </Button>
          )
        }
      />
      {editable && <ScanField label="Shipment number" onScan={(code) => go({ kind: "add", id, number: code })} tone={error ? "error" : "default"} message={error} />}
      {!editable && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {open && !can("order.fulfil") && <p className="text-sm">You can view this but not change it.</p>}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Shipments</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {manifest.shipmentIds.length === 0 ? (
            <p className="text-sm">No shipments on this manifest yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {manifest.shipmentIds.map((sid) => (
                <li key={sid} className="flex items-center gap-3">
                  <Link href={recordHref("shipments", sid)} className="font-semibold text-primary-text underline">
                    {numberOf(sid)}
                  </Link>
                  {editable && (
                    <Button variant="outline" onClick={() => go({ kind: "remove", id, shipmentId: sid })}>
                      Remove {numberOf(sid)}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
