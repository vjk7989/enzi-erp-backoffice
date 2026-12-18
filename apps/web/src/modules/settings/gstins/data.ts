"use client";

import { GstinRecordSchema, registrationsFrom, type GstinRecord } from "@enzi/domain/sales/gst";
import { useMemo } from "react";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/gst-registrations.json";
import { locationHooks, locationRepo } from "@/src/modules/buying/masters";

const ALL = { pageSize: 10_000 };
const AT = "2026-01-01T00:00:00.000Z";

/** The seed's four registrations, without their site lists (those follow from the locations). */
const records: GstinRecord[] = seed.map(({ locationIds: _sites, ...r }) => ({ ...r, id: `gst-${r.stateCode}`, createdAt: AT, updatedAt: AT })) as GstinRecord[];

export const gstinRepo = createLocalRepository<GstinRecord>({ name: "gst-registrations", schema: GstinRecordSchema, seed: records as never, version: 1, idPrefix: "gst" });
export const gstinHooks = createEntityHooks("gst-registrations", gstinRepo);

/** The registrations as the invoice code reads them: each stored GSTIN with the sites in its state. */
export async function loadRegistrations() {
  const [stored, sites] = await Promise.all([gstinRepo.list(ALL), locationRepo.list(ALL)]);
  return registrationsFrom(stored.items, sites.items);
}

export function useGstRegistrations() {
  const stored = gstinHooks.useList(ALL);
  const sites = locationHooks.useList(ALL);
  const recs = stored.data?.items;
  const locs = sites.data?.items;
  const registrations = useMemo(() => (recs && locs ? registrationsFrom(recs, locs) : []), [recs, locs]);
  return { registrations, records: recs ?? [], isPending: stored.isPending || sites.isPending };
}
