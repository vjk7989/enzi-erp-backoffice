"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { LocationForm } from "@/src/modules/stock/locations/location-form";

export default function Page() {
  return <RecordRoute backHref="/stock/locations" backLabel="Locations" render={(id) => <LocationForm id={id} />} />;
}
