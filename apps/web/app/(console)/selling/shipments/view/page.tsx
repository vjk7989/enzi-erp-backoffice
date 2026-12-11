"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { ShipmentDetail } from "@/src/modules/selling/shipments/shipment-detail";

export default function Page() {
  return <RecordRoute backHref="/selling/shipments" backLabel="Shipments" render={(id) => <ShipmentDetail id={id} />} />;
}
