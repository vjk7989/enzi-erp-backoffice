"use client";

import {
  LOCATION_KINDS,
  LOCATION_STATUSES,
  LocationBaseSchema,
  ZONE_KINDS,
  checkLocationLayout,
  type Bin,
  type Location,
  type Zone,
} from "@enzi/domain";
import { Button, EmptyState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "@/src/modules/buying/read-only";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { locationHooks } from "./data";

const FormSchema = LocationBaseSchema.omit({ id: true, createdAt: true, updatedAt: true }).superRefine(checkLocationLayout);
/** A bin as typed: the max stays text until save. */
type BinRow = Bin & { max: string };
const BACK = "/stock/locations";

export function LocationForm({ id }: { id?: string }) {
  const { data: existing, isPending } = locationHooks.useOne(id);
  const { can } = useSession();
  if (!can("location.manage")) {
    return <ReadOnlyNotice back={{ label: "Back to locations", href: BACK }} description="Only the founder keeps the locations." />;
  }
  if (id && isPending) return <PageHeader eyebrow="Stock" title="Edit location" />;
  if (id && !existing) {
    return (
      <EmptyState
        title="We could not find this location."
        action={
          <Link href={BACK} className="text-sm font-medium text-primary-text underline">
            Back to locations
          </Link>
        }
      />
    );
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Location }) {
  const router = useRouter();
  const create = locationHooks.useCreate();
  const update = locationHooks.useUpdate();
  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<Location["kind"]>(existing?.kind ?? "store");
  const [country, setCountry] = useState(existing?.country ?? "India");
  const [city, setCity] = useState(existing?.city ?? "");
  const [status, setStatus] = useState<NonNullable<Location["status"]>>(existing?.status ?? "active");
  const [zones, setZones] = useState<Zone[]>(existing?.zones ?? []);
  const [bins, setBins] = useState<BinRow[]>((existing?.bins ?? []).map((b) => ({ ...b, max: b.maxPieces === undefined ? "" : String(b.maxPieces) })));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setZone = (i: number, patch: Partial<Zone>) => setZones(zones.map((z, j) => (j === i ? { ...z, ...patch } : z)));
  const setBin = (i: number, patch: Partial<BinRow>) => setBins(bins.map((b, j) => (j === i ? { ...b, ...patch } : b)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = FormSchema.safeParse({
      name: name.trim(),
      kind,
      country: country.trim(),
      city: city.trim() || undefined,
      status,
      zones,
      bins: bins.map(({ max, ...b }) => ({ ...b, maxPieces: max.trim() === "" ? undefined : Number(max) })),
    });
    const next: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) next[issue.path.join(".")] ??= issue.message;
    bins.forEach((b, i) => {
      if (Number.isNaN(Number(b.max))) next[`bins.${i}.maxPieces`] = "Enter a whole number above zero, or leave it blank";
    });
    if (!parsed.success || Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setErrors({});
    if (existing) {
      await update.mutateAsync({ id: existing.id, patch: parsed.data });
      toast(`${parsed.data.name} is saved.`);
      router.push(recordHref("locations", existing.id));
    } else {
      const row = await create.mutateAsync(parsed.data);
      toast(`${row.name} is added to your locations.`);
      router.push(recordHref("locations", row.id));
    }
  };

  const back = existing ? recordHref("locations", existing.id) : BACK;

  return (
    <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title={existing ? `Edit ${existing.name}` : "New location"}
        subtitle={existing ? "Change the details, zones and bins." : "Add a store, warehouse or other place."}
        back={{ label: existing ? existing.name : "Stock · Locations", href: back }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Location name" htmlFor="l-name" error={errors.name} className="sm:col-span-2">
          <Input id="l-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Kind" htmlFor="l-kind">
          <Select value={kind} onValueChange={(v) => setKind(v as Location["kind"])}>
            <SelectTrigger id="l-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOCATION_KINDS.map((k) => (
                <SelectItem key={k} value={k} className="capitalize">
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Status" htmlFor="l-status">
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger id="l-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOCATION_STATUSES.map((s) => (
                <SelectItem key={s} value={s} className="capitalize">
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="City" htmlFor="l-city">
          <Input id="l-city" value={city} onChange={(e) => setCity(e.target.value)} />
        </Field>
        <Field label="Country" htmlFor="l-country" error={errors.country}>
          <Input id="l-country" value={country} onChange={(e) => setCountry(e.target.value)} />
        </Field>
      </div>

      <section aria-labelledby="zones-title" className="flex flex-col gap-3">
        <h2 id="zones-title" className="font-display text-base font-semibold">
          Zones
        </h2>
        {zones.map((z, i) => (
          <div key={i} className="grid items-start gap-3 sm:grid-cols-[8rem_1fr_10rem_auto]">
            <Field label={`Zone ${i + 1} code`} htmlFor={`z-code-${i}`} error={errors[`zones.${i}.code`]}>
              <Input id={`z-code-${i}`} value={z.code} onChange={(e) => setZone(i, { code: e.target.value })} />
            </Field>
            <Field label={`Zone ${i + 1} name`} htmlFor={`z-name-${i}`} error={errors[`zones.${i}.name`]}>
              <Input id={`z-name-${i}`} value={z.name} onChange={(e) => setZone(i, { name: e.target.value })} />
            </Field>
            <Field label={`Zone ${i + 1} kind`} htmlFor={`z-kind-${i}`}>
              <Select value={z.kind} onValueChange={(v) => setZone(i, { kind: v as Zone["kind"] })}>
                <SelectTrigger id={`z-kind-${i}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ZONE_KINDS.map((k) => (
                    <SelectItem key={k} value={k} className="capitalize">
                      {k}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button type="button" variant="outline" className="sm:mt-6" onClick={() => setZones(zones.filter((_, j) => j !== i))}>
              Remove zone {i + 1}
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" onClick={() => setZones([...zones, { code: "", name: "", kind: "storage" }])}>
            Add zone
          </Button>
        </div>
      </section>

      <section aria-labelledby="bins-title" className="flex flex-col gap-3">
        <h2 id="bins-title" className="font-display text-base font-semibold">
          Bins
        </h2>
        {bins.map((b, i) => (
          <div key={i} className="grid items-start gap-3 sm:grid-cols-[1fr_12rem_8rem_auto_auto]">
            <Field label={`Bin ${i + 1} code`} htmlFor={`b-code-${i}`} hint={i === 0 ? "Rack-aisle-shelf, like A-01-03." : undefined} error={errors[`bins.${i}.code`]}>
              <Input id={`b-code-${i}`} value={b.code} onChange={(e) => setBin(i, { code: e.target.value })} />
            </Field>
            <Field label={`Bin ${i + 1} zone`} htmlFor={`b-zone-${i}`} error={errors[`bins.${i}.zone`]}>
              <Select value={b.zone || undefined} onValueChange={(v) => setBin(i, { zone: v })}>
                <SelectTrigger id={`b-zone-${i}`}>
                  <SelectValue placeholder="Choose a zone" />
                </SelectTrigger>
                <SelectContent>
                  {zones.filter((z) => z.code.trim()).map((z) => (
                    <SelectItem key={z.code} value={z.code.trim()}>
                      {z.code} · {z.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={`Bin ${i + 1} max pieces`} htmlFor={`b-max-${i}`} hint="Blank is no limit." error={errors[`bins.${i}.maxPieces`]}>
              <Input
                id={`b-max-${i}`}
                inputMode="numeric"
                value={b.max}
                onChange={(e) => setBin(i, { max: e.target.value.trim() })}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:mt-7">
              <input type="checkbox" checked={b.oneStyleColour ?? false} onChange={(e) => setBin(i, { oneStyleColour: e.target.checked || undefined })} />
              One style and colour only
              <span className="sr-only"> for bin {i + 1}</span>
            </label>
            <Button type="button" variant="outline" className="sm:mt-6" onClick={() => setBins(bins.filter((_, j) => j !== i))}>
              Remove bin {i + 1}
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" onClick={() => setBins([...bins, { code: "", zone: zones[0]?.code.trim() ?? "", max: "" }])}>
            Add bin
          </Button>
        </div>
      </section>

      <div className="flex gap-2">
        <Button type="submit">Save location</Button>
        <Button variant="outline" asChild>
          <Link href={back}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
