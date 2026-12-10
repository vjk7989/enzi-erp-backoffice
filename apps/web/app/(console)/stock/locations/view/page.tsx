"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { LocationDetail } from "@/src/modules/stock/locations/location-detail";

export default function Page() {
  return <RecordRoute backHref="/stock/locations" backLabel="Locations" render={(id) => <LocationDetail id={id} />} />;
}
